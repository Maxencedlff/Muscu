"""Garde des tests : une page de test ne joint JAMAIS le vrai projet Supabase.

Les fausses coquilles natives (Capacitor simulé : isNativePlatform vrai) allument la remontée d'erreurs de l'app
(js/data/error-report.js), qui écrit en fetch direct vers ACCOUNT_CONFIG.url, l'adresse de PRODUCTION. Le 07/12/2026,
12 erreurs d'un test (« LocalNotifications.addListener is not a function ») sont arrivées dans error_reports de la prod.

NO_PROD_JS refuse fetch, sendBeacon, XMLHttpRequest et WebSocket vers *.supabase.co, sauf le stockage (/storage/v1/,
URL signées de photos et de vidéos) que les tests interceptent eux-mêmes (page.route). Chaque requête refusée est notée
dans window.__prodBlocked. Les faux serveurs des tests ne passent jamais par le réseau.

Injecté dans TOUTES les pages de test : importer ce module (fixtures.py, coach_web_fixtures.py et fake_account.py le
font) ajoute NO_PROD_JS à chaque contexte créé par Browser.new_context ou Browser.new_page de Playwright, en plus de
FAKE_ACCOUNT et des fausses coquilles qui l'injectent elles aussi (il ne s'installe qu'une fois par page).
"""

NO_PROD_JS = r"""
(() => {
  if (window.__noProd) return;
  window.__noProd = true;
  window.__prodBlocked = [];
  const prod = u => { try { const x = new URL(String(u?.url || u), location.href);
    return /(^|\.)supabase\.co$/i.test(x.hostname) && !x.pathname.startsWith('/storage/v1/'); } catch { return false; } };
  const note = u => { window.__prodBlocked.push(String(u?.url || u)); };
  const f = window.fetch;
  window.fetch = function (input, init) {
    if (prod(input)) { note(input); return Promise.reject(new TypeError('Bloqué par les tests : vrai Supabase')); }
    return f.apply(this, arguments);
  };
  if (navigator.sendBeacon) {
    const b = navigator.sendBeacon.bind(navigator);
    navigator.sendBeacon = (u, d) => (prod(u) ? (note(u), false) : b(u, d));
  }
  if (window.XMLHttpRequest) {
    const open = XMLHttpRequest.prototype.open, send = XMLHttpRequest.prototype.send;
    XMLHttpRequest.prototype.open = function (m, u) { this.__noProd = prod(u) ? String(u) : null; return open.apply(this, arguments); };
    XMLHttpRequest.prototype.send = function () {
      if (this.__noProd) { note(this.__noProd); throw new DOMException('Bloqué par les tests : vrai Supabase', 'NetworkError'); }
      return send.apply(this, arguments);
    };
  }
  if (window.WebSocket) {
    const WS = window.WebSocket;
    const Guard = function (u, p) {
      if (prod(String(u).replace(/^ws/i, 'http'))) { note(u); throw new DOMException('Bloqué par les tests : vrai Supabase', 'SecurityError'); }
      return p === undefined ? new WS(u) : new WS(u, p);
    };
    Guard.prototype = WS.prototype;
    for (const k of ['CONNECTING', 'OPEN', 'CLOSING', 'CLOSED']) Guard[k] = WS[k];
    window.WebSocket = Guard;
  }
})();
"""


def _install():
    """Ajoute NO_PROD_JS à chaque contexte de Playwright (API synchrone), une seule fois par processus."""
    try:
        from playwright.sync_api import Browser
    except ImportError:   # Playwright absent (tests sans navigateur)
        return
    if getattr(Browser, '_no_prod', False):
        return
    new_context, new_page = Browser.new_context, Browser.new_page

    def guarded_context(self, *a, **k):
        ctx = new_context(self, *a, **k)
        ctx.add_init_script(NO_PROD_JS)
        return ctx

    def guarded_page(self, *a, **k):
        page = new_page(self, *a, **k)
        page.context.add_init_script(NO_PROD_JS)
        return page

    Browser.new_context, Browser.new_page, Browser._no_prod = guarded_context, guarded_page, True


_install()
