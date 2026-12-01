// Worker mdlf-sonde : toutes les 5 minutes (cron), sonde les adresses de CIBLES, garde l'état dans
// le KV ETAT et envoie un mail par Email Routing (binding MAIL) à la panne, au retour, et au plus un
// rappel par heure. Toute la logique est dans logique.js (testée sous Node) ; ici, seulement les API.
import { EmailMessage } from 'cloudflare:email';
import { CIBLES, sonder, avancer, composer, mime } from './logique.js';

const CLE = 'etat';
const DE = 'sonde@mdlf.app';

export function cibles(env) {
  // Cible d'essai provisoire (variable CIBLE_ESSAI), pour vérifier la chaîne d'alerte sans toucher au code
  const essai = env.CIBLE_ESSAI ? [{ nom: 'essai de la sonde', url: env.CIBLE_ESSAI, mot: 'MDLF Training' }] : [];
  return [...CIBLES, ...essai];
}

export async function passage(env, maintenant = Date.now()) {
  if (!env.ETAT) throw new Error('KV ETAT absent : sans état, impossible de compter 2 échecs de suite');
  const liste = cibles(env);
  const resultats = await Promise.all(liste.map(async cible => ({ cible, ...(await sonder(cible, fetch)) })));
  const brut = await env.ETAT.get(CLE);
  const avant = brut ? JSON.parse(brut) : {};
  const { etat, evenements } = avancer(avant, resultats, maintenant);
  const mail = composer(evenements);
  if (mail) {
    const a = env.DESTINATAIRE;
    const raw = mime({ de: DE, a, ...mail, date: maintenant, id: `sonde-${maintenant}-${crypto.randomUUID()}` });
    // Si l'envoi échoue, on ne garde pas le nouvel état : le passage suivant refera le même constat et réessaiera.
    await env.MAIL.send(new EmailMessage(DE, a, raw));
    console.log(`mail envoyé : ${mail.sujet}`);
  }
  const ko = resultats.filter(r => !r.ok).map(r => `${r.cible.nom} (${r.detail})`);
  console.log(ko.length ? `en échec : ${ko.join(', ')}` : `${resultats.length} adresses OK`);
  // On n'écrit que si l'état change (KV gratuit : 1 000 écritures par jour)
  if (JSON.stringify(etat) !== JSON.stringify(avant)) await env.ETAT.put(CLE, JSON.stringify(etat));
}

export default {
  async scheduled(controller, env, ctx) {
    ctx.waitUntil(passage(env, controller.scheduledTime));
  },
  // Aucune page publique (workers_dev = false, pas de route) ; au cas où, rien à lire.
  async fetch() {
    return new Response('Not found', { status: 404 });
  },
};
