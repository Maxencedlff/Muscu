// Règles pures de la fonction alerte-admin (docs/ALERTE_MAIL.md) : quelles alertes partent par e-mail, et leur texte.
// Testées par tests/deno/alerte_admin.test.ts. Aucune donnée d'élève : seulement le nom de l'alerte et des sommes
// rendues par public.srv_admin_alert_claim (octets du stockage, Go du relais de la visio).

// Comparaison en temps constant du secret partagé (_shared/same-secret.js, commune à push-send et coach-photos-purge)
export { sameSecret } from '../_shared/same-secret.js';

// VoipTopicRefused : push VoIP de la visio refusés en nombre par APNs (DeviceTokenNotForTopic), 20261203010000_visio_voip.sql
// ReviewAccessRevoked : accès de revue d'Apple révoqué tout seul (30 codes faux en 24 h), 20261203020000_revue_apple.sql
// ErreursEnHausse : erreurs de l'app en hausse (pg_cron toutes les 15 min), 20261203030000_erreurs_en_hausse.sql
// PurgeRgpd : purge des durées de conservation RGPD en échec, 20261203050000_rgpd_durees.sql
export const ALERT_NAMES = ['StorageQuotaNear', 'StorageQuotaFull', 'VisioQuotaTurnNear', 'VisioQuotaTurn', 'AlerteEssai', 'VoipTopicRefused', 'ReviewAccessRevoked', 'ErreursEnHausse', 'PurgeRgpd'];
export const STORAGE_LIMIT_BYTES = 1_000_000_000;   // 1 Go du plan gratuit, compté comme la garde (puissances de 10)
const BILLING = 'supabase.com/dashboard › Billing';

export const isAlertName = (n) => typeof n === 'string' && ALERT_NAMES.includes(n);

// Nombre fini et positif, sinon null (un chiffre absent ou illisible ne s'affiche pas)
const num = (v) => {
  const n = typeof v === 'string' && v.trim() !== '' ? Number(v) : v;
  return typeof n === 'number' && Number.isFinite(n) && n >= 0 ? n : null;
};
const fr = (n) => String(n).replace('.', ',');
const round1 = (n) => Math.round(n * 10) / 10;

export function storageLine(figures) {
  const used = num(figures?.used_bytes);
  if (used === null) return 'Stockage Supabase : taille actuelle illisible.';
  const pct = Math.round((used / STORAGE_LIMIT_BYTES) * 100);
  return `Stockage Supabase à ${pct} % (${Math.round(used / 1_000_000)} Mo sur 1 Go).`;
}

export function visioLine(figures) {
  const used = num(figures?.used_gb), cap = num(figures?.cap_gb);
  if (used === null || cap === null || cap === 0) return 'Relais de la visio : consommation du mois illisible.';
  return `Relais de la visio à ${Math.round((used / cap) * 100)} % du plafond du mois (${fr(round1(used))} Go sur ${fr(round1(cap))} Go).`;
}

// Version la plus touchée, au format des builds de l'app (sinon rien : jamais un texte libre de la base dans l'e-mail)
const buildName = (b) => (typeof b === 'string' && /^[A-Za-z0-9._+-]{1,40}$/.test(b) ? b : null);

export function errorsLine(figures) {
  const hits = num(figures?.hits_15m), fresh = num(figures?.new_15m), build = buildName(figures?.top_build);
  if (hits === null) return "Erreurs de l'app en hausse : nombre illisible.";
  const nouvelles = fresh === null ? '' : ` dont ${Math.round(fresh)} erreur${Math.round(fresh) > 1 ? 's' : ''} nouvelle${Math.round(fresh) > 1 ? 's' : ''},`;
  return `${Math.round(hits)} erreurs de l'app en 15 minutes,${nouvelles}${build ? ` surtout sur la version ${build}` : ' toutes versions'}.`;
}

// { subject, text } de l'e-mail pour l'alerte name et les chiffres rendus par srv_admin_alert_claim
export function alertEmail(name, figures = {}) {
  switch (name) {
    case 'StorageQuotaNear':
      return {
        subject: 'MDLF : stockage Supabase bientôt plein',
        text: `${storageLine(figures)} Passe au plan Pro : ${BILLING}.`,
      };
    case 'StorageQuotaFull':
      return {
        subject: 'MDLF : stockage Supabase plein, vidéos et vocaux des bilans coupés',
        text: `${storageLine(figures)} Les vidéos et vocaux des bilans sont coupés (checkin_media_on), les photos restent possibles.\n`
          + `Passe au plan Pro : ${BILLING}, puis rallume checkin_media_on.`,
      };
    case 'VisioQuotaTurnNear':
      return {
        subject: 'MDLF : relais de la visio bientôt au plafond',
        text: `${visioLine(figures)} Au plafond, plus de nouveaux appels jusqu'au mois prochain.\n`
          + 'Plafond réglable par le secret VISIO_TURN_CAP_GB (1000 Go gratuits par mois chez Cloudflare).',
      };
    case 'VisioQuotaTurn':
      return {
        subject: 'MDLF : relais de la visio au plafond, nouveaux appels refusés',
        text: `${visioLine(figures)} Les nouveaux appels sont refusés jusqu'au mois prochain.\n`
          + 'Plafond réglable par le secret VISIO_TURN_CAP_GB (1000 Go gratuits par mois chez Cloudflare).',
      };
    case 'VoipTopicRefused':
      return {
        subject: "MDLF : la visio ne sonne plus app fermée (topic VoIP refusé par Apple)",
        text: "Apple refuse en nombre les push VoIP de la visio (DeviceTokenNotForTopic) : le topic est faux, pas les jetons, qui sont gardés.\n"
          + "Vérifier le secret APNS_TOPIC de push-send (absent ou com.mdlf.training, jamais avec .voip) et que la clé APNs est bien celle de l'équipe de l'app. "
          + "En attendant, les appels sonnent seulement app ouverte.",
      };
    case 'ReviewAccessRevoked':
      return {
        subject: "MDLF : accès de revue d'Apple révoqué (trop de codes faux)",
        text: "Un compte de démo de l'examen d'Apple a reçu 30 codes faux en 24 h : son accès est révoqué, ses sessions sont fermées.\n"
          + "Si l'examen est en cours, regarde le journal (creer_compte_revue.py --etat), puis recrée le code et l'accès (creer_compte_revue.py --ecrire).",
      };
    case 'AlerteEssai':
      return {
        subject: "MDLF : essai de l'alerte automatique",
        text: "Essai de l'alerte automatique du serveur MDLF Training : les alertes de stockage et de visio arriveront à cette adresse, au plus une par jour et par type.\n"
          + `État actuel : ${storageLine(figures)}`,
      };
    case 'ErreursEnHausse':
      return {
        subject: "MDLF : erreurs de l'app en hausse",
        text: `${errorsLine(figures)}\nLire : node scripts/erreurs-prod.mjs --jours 1. Au plus un e-mail par heure.`,
      };
    case 'PurgeRgpd':
      return {
        subject: 'MDLF : purge RGPD en échec',
        text: "Une étape de la purge horaire des durées de conservation (private.rgpd_purge) a échoué : des données peuvent dépasser la durée annoncée dans privacy.html.\n"
          + "Lire : node scripts/erreurs-prod.mjs --jours 1 (ligne PurgeRgpd, l'étape est dans le message). Au plus un e-mail par jour.",
      };
    default:
      return null;
  }
}
