// ═══════════════════════════════════════════════════════════
//  Mises à jour à chaud du contenu web (app iOS uniquement)
// ═══════════════════════════════════════════════════════════
'use strict';

// Principe (voir IOS.md) : la CI publie à chaque version de main un paquet du contenu web (zip) et un
// manifeste { version, seq, runtime, url, checksum }. L'app le télécharge en arrière-plan et l'applique
// au prochain lancement. Le module natif revient seul à la version précédente si le nouveau contenu
// ne confirme pas son démarrage (Native.ota.ready) sous 10 s.
// Règle Apple 2.5.2 : réservé aux corrections ; une nouvelle fonctionnalité passe par l'App Store.

// Adresses figées (audit du 12/11/2026, M1) : le manifeste vient toujours de l'une de ces origines, dans
// cet ordre, et le paquet qu'il désigne doit être sous « <origine>/bundles/ » de l'une d'elles. Un manifeste qui
// pointerait ailleurs (autre domaine, autre chemin, http) est refusé, même avec une empreinte valide.
// Notre domaine d'abord (ota.mdlf.app, 25/11/2026) : un changement d'hébergeur ne sera qu'un changement de DNS.
// Repli sur l'adresse Vercel si notre domaine ne répond pas (réseau, DNS, délai, erreur 5xx), pas sur un refus
// net (4xx). Le paquet est téléchargé sur l'origine dont le manifeste a répondu (otaBundleFrom). Le repli est
// sûr : la vérification ne change pas (empreinte ou signature contrôlées par le module natif avec la clé publique
// compilée dans l'app), quelle que soit l'origine.
const OTA_ORIGINS = Object.freeze(['https://ota.mdlf.app/', 'https://mdlf-ota.vercel.app/']);
const SHELL_RUNTIME_KEY = 'mdlf_shell_runtime';
const OTA_CHECK_EVERY   = 6 * 3_600_000;   // au retour au premier plan, au plus toutes les 6 h
const OTA_TIMEOUT       = 8_000;
// Installée après 5 min passées en arrière-plan : on rouvre l'app plus tard et on est à jour. Avant,
// seule la fermeture complète de l'app l'installait ; iOS ne ferme presque jamais une app en
// arrière-plan, donc la mise à jour attendait des jours (il fallait « Rechercher une mise à jour »).
const OTA_BACKGROUND_MS = 5 * 60_000;

// Conditions d'installation d'une mise à jour en file. Séance en cours : JAMAIS en arrière-plan (un
// long repos, un appel…), seulement si l'app est fermée puis rouverte, comme quand iOS la ferme de
// lui-même ; la séance, enregistrée à chaque série, est alors restaurée. Hors séance : après 5 min
// en arrière-plan. Rebasculées au début et à la fin de chaque séance (otaSessionChanged).
function otaDelayConditions(sessionActive) {
  return sessionActive ? [{ kind: 'kill' }] : [{ kind: 'background', value: String(OTA_BACKGROUND_MS) }];
}

let otaLastCheck = 0;
let otaBusy      = false;

// Contenu en place (window.MDLF_BUILD est généré par scripts/build-web.mjs ; absent dans la PWA)
function currentBuild() {
  return window.MDLF_BUILD || null;
}

// Adresse de paquet acceptée : préfixe exact, puis un seul nom de fichier « <version>.zip » fait de
// caractères sûrs. Le contrôle porte sur le texte brut, sans le décoder : « % » (encodages),
// « @ » (identifiants), « / » ou « \ » (autre dossier, « // »), « ? » et « # » sont refusés d'office,
// et un nom qui commence par « . » aussi (« .. »). Le nom de domaine est en minuscules dans le
// préfixe : « MDLF-OTA… » ou un port (« :443 ») ne passent pas non plus.
const OTA_BUNDLE_NAME = /^[0-9A-Za-z][0-9A-Za-z._-]*\.zip$/;
function otaBundleName(url) {
  if (typeof url !== 'string') return null;
  const prefix = OTA_ORIGINS.map(o => o + 'bundles/').find(p => url.startsWith(p));
  const name = prefix ? url.slice(prefix.length) : '';
  return OTA_BUNDLE_NAME.test(name) ? name : null;
}
function otaBundleUrlAllowed(url) { return otaBundleName(url) !== null; }
// Adresse du paquet sur l'origine dont le manifeste a répondu (le manifeste publié par ota.yml peut nommer l'autre)
function otaBundleFrom(url, origin) {
  const name = otaBundleName(url);
  return name && OTA_ORIGINS.includes(origin) ? origin + 'bundles/' + name : null;
}
// Repli sur l'origine suivante : réseau, DNS ou délai dépassé (error), ou erreur du serveur (5xx)
function otaShouldFallback({ error = false, status = 0 } = {}) {
  return !!error || (Number.isInteger(status) && status >= 500);
}

// Empreinte du paquet, sous l'une des deux formes publiées par scripts/ota-bundle.py :
//  - sans signature (builds sans publicKey) : SHA-256 en hexadécimal ;
//  - signée (builds avec publicKey Capgo, docs/BUILD.md) : SHA-256 chiffré par la clé privée (base64)
//    et clé de session « iv:clé » (base64). Le module natif vérifie la signature avec la clé publique
//    compilée dans l'app et refuse tout paquet sans clé de session valide.
const OTA_B64 = '[A-Za-z0-9+/]+={0,2}';
function otaChecksumValid(manifest) {
  if (manifest.sessionKey === undefined) return /^[0-9a-f]{64}$/.test(manifest.checksum || '');
  return new RegExp(`^${OTA_B64}$`).test(manifest.checksum || '')
    && new RegExp(`^${OTA_B64}:${OTA_B64}$`).test(manifest.sessionKey || '');
}

// Décision pure : faut-il télécharger ce manifeste ? Renvoie { download, reason }.
//   build        : contenu en place { version, seq, runtime, runtimeSeq }
//   shellRuntime : empreinte native de l'app installée
//   failed       : versions déjà tentées et en échec (jamais retentées)
// Empreintes différentes : runtimeSeq (date d'apparition de la coquille, scripts/runtime-version.mjs)
// dit laquelle est la plus récente. seq ne le dit pas : la build 91, faite depuis une branche, avait un
// contenu plus ancien que l'OTA publiée ensuite depuis main pour la coquille précédente (17/11/2026).
//   'nouvelle build'      : l'OTA vise une coquille plus récente, la build installée est en retard ;
//   'pas encore publiée'  : l'OTA vise une coquille plus ancienne, celle de cette build n'est pas sortie ;
//                           aussi quand l'une des deux dates manque (rien n'est affirmé sans preuve).
function liveUpdateDecision(manifest, { build, shellRuntime, failed = [] }) {
  const no = reason => ({ download: false, reason });
  if (!build) return no('contenu sans informations de version');
  if (!manifest || typeof manifest.version !== 'string' || !Number.isFinite(manifest.seq)
      || !otaBundleUrlAllowed(manifest.url) || !otaChecksumValid(manifest)) {
    return no('manifeste invalide');
  }
  // Avant l'empreinte : une OTA plus ancienne que le contenu en place (faite pour une build
  // précédente) ne demande rien, l'app est à jour
  if (!(manifest.seq > build.seq)) return no('à jour');
  if (manifest.runtime !== shellRuntime) {
    const m = manifest.runtimeSeq, b = build.runtimeSeq;
    return no(Number.isFinite(m) && Number.isFinite(b) && m > b ? 'nouvelle build' : 'pas encore publiée');
  }
  if (failed.includes(manifest.version)) return no('version déjà en échec');
  return { download: true, reason: 'nouvelle version ' + manifest.version };
}

// Empreinte native de l'app installée : connue avec certitude quand le contenu d'origine tourne
async function shellRuntime() {
  const build = currentBuild();
  const cur = await Native.ota.current();
  if (build && cur?.bundle?.id === 'builtin') {
    try { localStorage.setItem(SHELL_RUNTIME_KEY, build.runtime); } catch {}
    return build.runtime;
  }
  try { return localStorage.getItem(SHELL_RUNTIME_KEY) || build?.runtime || null; } catch { return build?.runtime || null; }
}

// Manifeste de la première origine qui répond : { manifest, origin }, ou null (aucune ne répond, ou refus net)
async function fetchManifest() {
  for (const origin of OTA_ORIGINS) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), OTA_TIMEOUT);
    let res = null;
    try { res = await fetch(origin + 'manifest.json', { cache: 'no-store', signal: ctrl.signal }); }
    catch { res = null; }
    finally { clearTimeout(timer); }
    if (otaShouldFallback({ error: !res, status: res?.status })) continue;
    if (!res.ok) return null;
    try { return { manifest: await res.json(), origin }; } catch { return null; }
  }
  return null;
}

// Vérifie, télécharge et programme la mise à jour.
//   now = true (bouton des Réglages) : appliquée tout de suite si aucune séance n'est en cours.
// Renvoie { status: 'none' | 'ready' | 'applied' | 'error', reason }
async function checkLiveUpdate({ now = false } = {}) {
  if (!Native.isNative || otaBusy) return { status: 'none', reason: 'indisponible' };
  otaBusy = true;
  otaLastCheck = Date.now();
  try {
    const got = await fetchManifest();
    if (!got) return { status: 'error', reason: 'serveur de mise à jour injoignable' };
    const manifest = got.manifest;
    const bundles = await Native.ota.list();
    const decision = liveUpdateDecision(manifest, {
      build: currentBuild(),
      shellRuntime: await shellRuntime(),
      failed: bundles.filter(b => b.status === 'error').map(b => b.version),
    });
    if (!decision.download) return { status: 'none', reason: decision.reason };

    const bundle = bundles.find(b => b.version === manifest.version && b.status === 'success')
      || await Native.ota.download({ url: otaBundleFrom(manifest.url, got.origin), version: manifest.version, checksum: manifest.checksum,
        sessionKey: manifest.sessionKey });
    if (!bundle?.id) return { status: 'error', reason: 'téléchargement impossible' };

    if (now && !activeSession && await Native.ota.applyNow(bundle.id)) return { status: 'applied', reason: manifest.version };
    return (await Native.ota.applyAtNextLaunch(bundle.id, otaDelayConditions(!!activeSession)))
      ? { status: 'ready', reason: manifest.version }
      : { status: 'error', reason: 'mise à jour non programmée' };
  } finally {
    otaBusy = false;
  }
}

// Démarrage de l'app iOS : confirme le contenu en place, puis vérifie sans bloquer l'affichage
function liveUpdateBoot() {
  if (!Native.isNative) return;
  Native.ota.ready();
  otaSessionChanged();   // séance restaurée au lancement : une mise à jour en file l'attend
  setTimeout(() => { checkLiveUpdate(); }, 3_000);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && Date.now() - otaLastCheck > OTA_CHECK_EVERY) checkLiveUpdate();
  });
}

// Début ou fin de séance : une mise à jour déjà en file change de conditions (jamais pendant une
// séance, après 5 min en arrière-plan sinon). Sans mise à jour en file, rien à faire.
async function otaSessionChanged() {
  if (!Native.isNative) return;
  if (!(await Native.ota.pending())) return;
  await Native.ota.setDelay(otaDelayConditions(!!activeSession));
}

function liveUpdateLabel() {
  const b = currentBuild();
  return b ? t('update.content', { version: b.version }) : '';
}

// Raison montrée à la personne : les raisons restent des valeurs internes en français (tests, journal), traduites à
// l'affichage ; une raison inconnue (numéro de version) s'affiche telle quelle
const OTA_REASON_KEYS = {
  'contenu sans informations de version': 'update.reasonNoBuild', 'manifeste invalide': 'update.reasonBadManifest',
  'version déjà en échec': 'update.reasonFailedBefore', 'indisponible': 'update.reasonUnavailable',
  'serveur de mise à jour injoignable': 'update.reasonUnreachable', 'téléchargement impossible': 'update.reasonDownload',
  'mise à jour non programmée': 'update.reasonNotScheduled',
};
const otaReasonText = reason => (Object.hasOwn(OTA_REASON_KEYS, reason) ? t(OTA_REASON_KEYS[reason]) : reason);

// Texte du toast quand rien n'est téléchargé
async function liveUpdateNoneText(reason) {
  if (reason === 'à jour') return t('update.latest');
  if (reason === 'pas encore publiée') return t('update.noneYet');
  if (reason === 'nouvelle build') {
    // « disponible » seulement si le serveur annonce une build minimale plus récente que celle installée
    // (app_config.min_build, js/data/min-build.js) : une OTA peut précéder sa build, ou un changement
    // natif être annulé. Sinon « arrive bientôt » (relecture de l'auditeur, 18/11/2026).
    let store = 'TestFlight', available = false;
    try { if (!minBuildUpdateUrl(await accessStoreEnvironment()).includes('testflight')) store = t('update.appStore'); } catch {}
    try { const r = await minBuildFetch(); available = r.ok && minBuildBlocks(await Native.appBuild(), r.min); } catch {}
    return t(available ? 'update.nativeAvailable' : 'update.nativeSoon', { store });
  }
  return t('update.none', { reason: otaReasonText(reason) });
}

registerActions({
  'live-update-check': async () => {
    if (activeSession) { showToast(t('update.finishFirst')); return; }
    showToast(t('update.searching'));
    const r = await checkLiveUpdate({ now: true });
    if (r.status === 'none') showToast(await liveUpdateNoneText(r.reason));
    else if (r.status === 'ready') showToast(t('update.ready'));
    else if (r.status === 'error') showToast(t('update.failed', { reason: otaReasonText(r.reason) }), { error: true });
    // 'applied' : l'app se recharge sur le nouveau contenu
  },
});
