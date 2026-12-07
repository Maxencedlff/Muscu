// Service worker du site du coach (docs/COACH_WEB.md, « Installer sur cet appareil »). Il n'existe que pour rendre le
// site installable (Chrome n'offre l'installation en un clic qu'à un site dont le service worker répond aux pages) :
//  - pages du site (navigations) : toujours le réseau ; hors ligne seulement, la page fixe offline.html ;
//  - tout le reste (scripts, styles, Supabase, Apple, Open Food Facts, photos) : jamais touché, le navigateur seul ;
//  - seuls offline.html et sa feuille de style sont gardés en cache : aucune donnée d'élève, aucune réponse du serveur.
// Changer OFFLINE (nom du cache) quand offline.html ou offline.css changent.
'use strict';
const OFFLINE = 'mdlf-coach-offline-2';
const FILES = ['offline.html', 'css/offline.css'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(OFFLINE).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== OFFLINE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
// Le site sert ses pages sans « .html » (cleanUrls) : offline.html est redirigé en 308 vers /offline, et la copie gardée
// est une réponse « redirigée ». Le navigateur refuse d'en faire la réponse d'une navigation (page d'erreur du
// navigateur à la place de la page hors ligne, campagne du 07/12) : elle est recopiée, sans la marque de redirection.
async function unredirected(r) {
  if (!r.redirected) return r;
  return new Response(await r.blob(), { status: r.status, statusText: r.statusText, headers: r.headers });
}
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  if (req.mode === 'navigate') {
    e.respondWith(fetch(req).catch(() => caches.match('offline.html', { cacheName: OFFLINE }).then(r => r ? unredirected(r) : Response.error())));
    return;
  }
  // La feuille de la page hors ligne : le réseau d'abord, la copie gardée seulement s'il ne répond pas
  const url = new URL(req.url);
  if (url.origin === self.location.origin && url.pathname === new URL('css/offline.css', self.registration.scope).pathname) {
    e.respondWith(fetch(req).catch(() => caches.match(req, { cacheName: OFFLINE }).then(r => r || Response.error())));
  }
});
