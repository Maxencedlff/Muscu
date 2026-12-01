// Logique pure de la sonde mdlf-sonde (aucune API Cloudflare ici) : ce que l'on sonde, comment on
// juge une réponse, quand on écrit, et le texte du mail. worker.js ne fait que brancher ces règles
// sur fetch, le KV et l'envoi d'Email Routing ; les tests (sonde.test.mjs) les lancent sous Node.

export const CIBLES = [
  { nom: 'mdlf.app', url: 'https://mdlf.app/privacy.html', mot: 'MDLF Training' },
  { nom: 'coach.mdlf.app', url: 'https://coach.mdlf.app/', mot: 'MDLF Coach' },
  { nom: 'ota.mdlf.app', url: 'https://ota.mdlf.app/manifest.json', mot: '"runtime"' },
  { nom: 'mdlf-ota.vercel.app (build 133)', url: 'https://mdlf-ota.vercel.app/manifest.json', mot: '"runtime"' },
  { nom: 'Supabase health', url: 'https://yopptmdjtnezmccdvaxf.supabase.co/functions/v1/health', mot: '"ok":true' },
];

export const DELAI_MS = 10_000; // délai de chaque requête
export const INTERVALLE_MS = 5 * 60_000; // cron */5 : sert à dater le début d'une panne
export const ECHECS_AVANT_ALERTE = 2;
export const RAPPEL_MS = 60 * 60_000; // au plus un rappel par heure pendant une panne

// Une réponse est bonne si : code 200 ET le mot attendu est dans le corps.
export function juger(cible, statut, corps) {
  if (statut !== 200) return { ok: false, detail: `code HTTP ${statut}` };
  if (!String(corps).includes(cible.mot)) return { ok: false, detail: `200 mais « ${cible.mot} » absent` };
  return { ok: true, detail: '200' };
}

// Interroge une cible. fetchFn est injecté (fetch réel en production, faux dans les tests).
export async function sonder(cible, fetchFn, delaiMs = DELAI_MS) {
  try {
    const r = await fetchFn(cible.url, {
      method: 'GET',
      redirect: 'follow',
      headers: { 'user-agent': 'mdlf-sonde/1', 'cache-control': 'no-cache' },
      signal: AbortSignal.timeout(delaiMs),
    });
    const corps = await r.text();
    return juger(cible, r.status, corps);
  } catch (e) {
    const nom = e && e.name;
    if (nom === 'TimeoutError' || nom === 'AbortError') return { ok: false, detail: `pas de réponse en ${delaiMs / 1000} s` };
    return { ok: false, detail: `erreur réseau (${nom || 'inconnue'})` };
  }
}

// État gardé entre deux passages : { [url]: { echecs, depuis, panne, dernierMail, detail } }.
// Une cible qui va bien n'a pas d'entrée, donc l'état ne change pas (et le KV n'est pas réécrit)
// tant que tout va bien. Une cible retirée de CIBLES perd son entrée sans mail.
//
// Rend le nouvel état et la liste des événements à envoyer : panne, rappel ou retour.
export function avancer(etatAvant, resultats, maintenant) {
  const etat = {};
  const evenements = [];
  for (const { cible, ok, detail } of resultats) {
    const avant = (etatAvant || {})[cible.url];
    if (ok) {
      if (avant && avant.panne) evenements.push({ type: 'retour', cible, depuis: avant.depuis, maintenant });
      continue;
    }
    const e = avant
      ? { ...avant, echecs: avant.echecs + 1, detail }
      // Premier échec : la panne a commencé entre le passage précédent (bon) et celui-ci.
      : { echecs: 1, depuis: maintenant - INTERVALLE_MS, panne: false, dernierMail: null, detail };
    if (!e.panne && e.echecs >= ECHECS_AVANT_ALERTE) {
      e.panne = true;
      e.dernierMail = maintenant;
      evenements.push({ type: 'panne', cible, depuis: e.depuis, maintenant, detail });
    } else if (e.panne && maintenant - e.dernierMail >= RAPPEL_MS) {
      e.dernierMail = maintenant;
      evenements.push({ type: 'rappel', cible, depuis: e.depuis, maintenant, detail });
    }
    etat[cible.url] = e;
  }
  return { etat, evenements };
}

export function duree(ms) {
  const min = Math.max(1, Math.round(ms / 60_000));
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  const reste = min % 60;
  return reste ? `${h} h ${String(reste).padStart(2, '0')}` : `${h} h`;
}

function heure(ms) {
  return new Date(ms).toLocaleString('fr-FR', { timeZone: 'Europe/Paris', dateStyle: 'short', timeStyle: 'short' });
}

function ligne(ev) {
  const d = duree(ev.maintenant - ev.depuis);
  if (ev.type === 'retour') return `${ev.cible.nom} répond de nouveau (panne d'environ ${d}).`;
  return `${ev.cible.nom} ne répond plus (depuis ${d} environ) : ${ev.detail}.`;
}

// Un seul mail par passage, même si plusieurs adresses changent d'état en même temps.
export function composer(evenements) {
  if (!evenements.length) return null;
  let sujet;
  if (evenements.length === 1) {
    const ev = evenements[0];
    const d = duree(ev.maintenant - ev.depuis);
    sujet = ev.type === 'retour'
      ? `MDLF : ${ev.cible.nom} répond de nouveau`
      : `MDLF : ${ev.cible.nom} ne répond plus (depuis ${d})`;
  } else {
    const pannes = evenements.filter(e => e.type !== 'retour').length;
    const retours = evenements.length - pannes;
    const morceaux = [];
    if (pannes) morceaux.push(`${pannes} adresse${pannes > 1 ? 's' : ''} ne répond${pannes > 1 ? 'ent' : ''} plus`);
    if (retours) morceaux.push(`${retours} répond${retours > 1 ? 'ent' : ''} de nouveau`);
    sujet = `MDLF : ${morceaux.join(', ')}`;
  }
  const lignes = evenements.map(ev => `- ${ligne(ev)}\n  ${ev.cible.url}`);
  const texte = [
    ...lignes,
    '',
    `Vu par la sonde Cloudflare mdlf-sonde le ${heure(evenements[0].maintenant)} (heure de Paris).`,
    'Alerte après 2 échecs de suite, puis un rappel par heure au plus. Détails : docs/SURVEILLANCE.md.',
  ].join('\n');
  return { sujet, texte };
}

// Encodage RFC 2047 d'un en-tête UTF-8 (sujet avec accents).
function enTete(texte) {
  return /^[\x20-\x7e]*$/.test(texte) ? texte : `=?UTF-8?B?${base64(texte)}?=`;
}

function base64(texte) {
  const octets = new TextEncoder().encode(texte);
  let bin = '';
  for (const o of octets) bin += String.fromCharCode(o);
  return btoa(bin);
}

// MIME minimal, construit à la main : un seul corps texte en UTF-8, encodé en base64.
export function mime({ de, a, sujet, texte, date, id }) {
  const corps = base64(texte).replace(/.{1,76}/g, '$&\r\n');
  return [
    `From: MDLF sonde <${de}>`,
    `To: <${a}>`,
    `Subject: ${enTete(sujet)}`,
    `Date: ${new Date(date).toUTCString().replace('GMT', '+0000')}`,
    `Message-ID: <${id}@mdlf.app>`,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset=UTF-8',
    'Content-Transfer-Encoding: base64',
    '',
    corps,
  ].join('\r\n');
}
