"""Garde des tests : une page de test ne joint JAMAIS le vrai projet Supabase.

Les fausses coquilles natives (Capacitor simulé : isNativePlatform vrai) allument la remontée d'erreurs de l'app
(js/data/error-report.js), qui écrit en fetch direct vers ACCOUNT_CONFIG.url, l'adresse de PRODUCTION. Le 07/12/2026,
12 erreurs d'un test (« LocalNotifications.addListener is not a function ») sont arrivées dans error_reports de la prod.
NO_PROD_JS, injecté avant l'app avec chaque fausse coquille, refuse toute requête fetch ou sendBeacon vers *.supabase.co, sauf
le stockage que les tests interceptent eux-mêmes (notée dans window.__prodBlocked pour qui veut la vérifier) ; les faux serveurs des tests ne passent jamais par fetch.
"""

NO_PROD_JS = r"""
(() => {
  if (window.__noProd) return;
  window.__noProd = true;
  window.__prodBlocked = [];
  // Stockage (/storage/v1/, URL signées de photos et de vidéos) laissé passer : les tests l'interceptent (page.route)
  const prod = u => { try { const x = new URL(String(u?.url || u), location.href);
    return /(^|\.)supabase\.co$/i.test(x.hostname) && !x.pathname.startsWith('/storage/v1/'); } catch { return false; } };
  const f = window.fetch;
  window.fetch = function (input, init) {
    if (prod(input)) { window.__prodBlocked.push(String(input?.url || input)); return Promise.reject(new TypeError('Bloqué par les tests : vrai Supabase')); }
    return f.apply(this, arguments);
  };
  if (navigator.sendBeacon) {
    const b = navigator.sendBeacon.bind(navigator);
    navigator.sendBeacon = (u, d) => (prod(u) ? (window.__prodBlocked.push(String(u)), false) : b(u, d));
  }
})();
"""
