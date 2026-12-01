// Règles pures de review-signin (comptes de démo de l'examen d'Apple, docs/REVUE_APPLE.md section 3), sans réseau.
// Testées par tests/deno/review_signin.test.ts.

// Seules les adresses de notre domaine peuvent être des comptes de démo : l'app n'appelle la fonction que pour elles
// (js/data/account.js), jamais avec l'adresse d'un vrai utilisateur.
export const REVIEW_DOMAIN = '@mdlf.app';

// Corps { email, code } : adresse de notre domaine (254 caractères au plus) et code à 6 chiffres, sinon null
export function reviewInput(body) {
  const email = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : '';
  const code = typeof body?.code === 'string' ? body.code.trim() : '';
  if (!email || email.length > 254 || !email.endsWith(REVIEW_DOMAIN) || !/^[a-z0-9._+-]+@mdlf\.app$/.test(email)) return null;
  if (!/^\d{6}$/.test(code)) return null;
  return { email, code };
}

// Empreinte du code : HMAC-SHA-256(secret, « mdlf-revue-v1|adresse|code »), en hexadécimal. Le même calcul est fait par
// le script qui crée les comptes (creer_compte_revue.py) : seule l'empreinte va en base.
export async function reviewHash(pepper, email, code) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(pepper), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`mdlf-revue-v1|${email}|${code}`));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

// Secret long (32 octets en hexadécimal au moins), sinon la fonction refuse de servir
export const pepperOk = (p) => typeof p === 'string' && /^[0-9a-f]{64,}$/.test(p);
