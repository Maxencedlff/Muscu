// ═══════════════════════════════════════════════════════════
//  Langue de l'app envoyée au compte (docs/ANGLAIS.md, section Serveur) : les notifications push et l'e-mail du code
//  de connexion partent dans la langue de l'app.
//
//  - Deux endroits côté serveur : public.account_langs, par account_set_lang (lu par push-send, migration
//    20261203060000_langue.sql), et les métadonnées du compte (user_metadata.lang, sb.auth.updateUser), lues par le
//    modèle d'e-mail de Supabase Auth ({{ .Data.lang }}, supabase/templates/). Un compte neuf reçoit déjà sa langue
//    avec son premier code (signInWithOtp, options.data, js/data/account.js).
//  - Quand : à chaque changement d'état du compte (onAccountChange : démarrage, connexion, fin de synchro, retour du
//    réseau). Changer de langue dans Réglages recharge l'app : c'est le démarrage qui l'envoie. Une seule fois par
//    compte et par langue (mdlf_account_lang : « <compte>:<langue> » envoyé sans erreur), jamais deux envois en même
//    temps, sans rien attendre ni bloquer.
//  - Hors ligne ou serveur en erreur : réessayé au prochain changement d'état, pas avant 60 s. Serveur sans la
//    migration (PGRST202) : plus rien demandé jusqu'au prochain lancement, rien d'affiché. Métadonnées refusées :
//    les notifications restent dans la bonne langue, réessayé au prochain lancement.
//  - Couche données : aucun affichage.
// ═══════════════════════════════════════════════════════════
'use strict';

const ACCOUNT_LANG_KEY = 'mdlf_account_lang';
const ACCOUNT_LANG_RETRY_MS = 60_000;
const accountLangState = { busy: false, missing: false, failedAt: 0 };

// Langue à envoyer pour ce compte, ou null (rien à faire). Pure : sent = valeur de mdlf_account_lang
function accountLangToSend({ userId, lang, sent }) {
  if (typeof userId !== 'string' || !userId || !LANGS.includes(lang)) return null;
  return sent === `${userId}:${lang}` ? null : lang;
}

const accountLangMissing = e => e?.code === 'PGRST202' || /could not find the function/i.test(String(e?.message || ''));

// Envoie la langue si besoin. Rend 'sent' | 'skip' | 'busy' | 'wait' | 'missing' | 'failed' (pour les tests ; l'app
// n'attend jamais le résultat). client et user : le client Supabase et le compte (account.js) ; now : horloge
async function accountLangSync({ client = sb, user = account.user, lang = LANG, now = Date.now() } = {}) {
  if (!client || !user) return 'skip';
  if (accountLangState.missing) return 'missing';
  if (accountLangState.busy) return 'busy';
  let sent = null;
  try { sent = localStorage.getItem(ACCOUNT_LANG_KEY); } catch { /* stockage indisponible : renvoyé */ }
  const want = accountLangToSend({ userId: user.id, lang, sent });
  if (!want) return 'skip';
  if (accountLangState.failedAt && now - accountLangState.failedAt < ACCOUNT_LANG_RETRY_MS) return 'wait';
  accountLangState.busy = true;
  try {
    const { error } = await client.rpc('account_set_lang', { p_lang: want });
    if (error) {
      if (accountLangMissing(error)) { accountLangState.missing = true; return 'missing'; }
      throw error;
    }
    // E-mail du code : le modèle lit les métadonnées. Déjà bonnes : rien. Refusées : les push sont posés, l'e-mail
    // sera réessayé au prochain lancement (la marque n'est pas posée)
    if (user.user_metadata?.lang !== want) {
      const { error: metaErr } = await client.auth.updateUser({ data: { lang: want } });
      if (metaErr) throw metaErr;
    }
    try { localStorage.setItem(ACCOUNT_LANG_KEY, `${user.id}:${want}`); } catch { /* renvoyé au prochain lancement */ }
    accountLangState.failedAt = 0;
    return 'sent';
  } catch {
    accountLangState.failedAt = now || 1;
    return 'failed';
  } finally {
    accountLangState.busy = false;
  }
}

onAccountChange(() => { accountLangSync().catch(() => { /* jamais d'erreur visible */ }); });
