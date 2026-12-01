// Limite de fréquence en mémoire, commune aux fonctions publiques sans jeton (error-report, health).
// Logique pure, testée par tests/unit/error-report.mjs et tests/deno (error_report, health).

// Limite de fréquence par appareil SANS garder l'adresse IP : la clé est une empreinte de l'IP avec un sel
// tiré au démarrage de l'instance (jamais écrit, jamais journalisé, perdu à son arrêt), gardée en mémoire
// seulement le temps de la fenêtre. Au-delà de maxKeys clés, tout est oublié (mémoire bornée).
// hit(key, now) → true si l'appel passe. Une limite globale par heure est en plus tenue par la base.
export function makeLimiter({ max = 20, windowMs = 10 * 60_000, maxKeys = 5000 } = {}) {
  const hits = new Map();
  return {
    hit(key, now = Date.now()) {
      const cur = hits.get(key);
      if (!cur || now - cur.start >= windowMs) {
        if (!cur && hits.size >= maxKeys) hits.clear();
        hits.set(key, { start: now, n: 1 });
        return true;
      }
      cur.n++;
      return cur.n <= max;
    },
    size: () => hits.size,
  };
}

// Adresse de l'appelant telle que la donne la passerelle (première de x-forwarded-for), '' sinon.
// Ne sert qu'à calculer la clé de makeLimiter, jamais stockée.
export function clientAddress(headers) {
  const xff = headers.get('x-forwarded-for') || '';
  return (xff.split(',')[0] || headers.get('cf-connecting-ip') || '').trim().slice(0, 64);
}
