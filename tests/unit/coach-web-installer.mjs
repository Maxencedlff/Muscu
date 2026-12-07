// ═══════════════════════════════════════════════════════════
//  Site du coach installable (docs/COACH_WEB.md, « Installer sur cet appareil ») : quel appareil reçoit quelle offre
//  (js/desk/install-model.js), manifeste, icônes (le logo du raccourci MDLF Coach, réduit, jamais redessiné), service
//  worker (réseau d'abord, rien des élèves en cache), CSP, et construction : fichiers sur le site, rien dans la copie
//  embarquée de l'app. Le parcours dans les navigateurs : tests/test_coach_web_installer.py.
// ═══════════════════════════════════════════════════════════
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { buildCoachWeb, INSTALL_FILES, siteWithoutMetaCsp } from '../../scripts/build-coach-web.mjs';

// Agents de navigateurs réels (relevés sur les appareils)
const UA = {
  chromeWin: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36',
  edgeWin: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36 Edg/142.0.0.0',
  chromeMac: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36',
  firefoxMac: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:145.0) Gecko/20100101 Firefox/145.0',
  safariMac: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.1 Safari/605.1.15',
  safariMac16: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/16.6 Safari/605.1.15',
  iphone: 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.1 Mobile/15E148 Safari/604.1',
  chromeIphone: 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/142.0.0.0 Mobile/15E148 Safari/604.1',
  ipadMini: 'Mozilla/5.0 (iPad; CPU OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.6 Mobile/15E148 Safari/604.1',
  android: 'Mozilla/5.0 (Linux; Android 16; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Mobile Safari/537.36',
};

export default function ({ test, assert, ROOT }) {
  const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
  const ctx = vm.createContext({});
  vm.runInContext(read('coach-web/js/desk/install-model.js'), ctx);
  const run = code => vm.runInContext(code, ctx);
  const device = (ua, maxTouchPoints = 0) => run(`deskInstallDevice(${JSON.stringify({ ua, maxTouchPoints })})`);
  const offer = o => run(`deskInstallOffer(${JSON.stringify(o)})`);

  test('installer : appareil reconnu (iPad en Safari se présente comme un Mac : écran tactile)', () => {
    assert.equal(device(UA.iphone, 5), 'iphone');
    assert.equal(device(UA.chromeIphone, 5), 'iphone');
    assert.equal(device(UA.ipadMini, 5), 'ipad');
    assert.equal(device(UA.safariMac, 5), 'ipad', 'iPadOS 13 et plus : agent de Mac, maxTouchPoints 5');
    assert.equal(device(UA.safariMac, 0), 'mac-safari');
    assert.equal(device(UA.safariMac16, 0), 'other', '« Ajouter au Dock » : Safari 17 et plus');
    for (const k of ['chromeWin', 'edgeWin', 'chromeMac', 'firefoxMac', 'android']) assert.equal(device(UA[k], k === 'android' ? 5 : 0), 'other', k);
    assert.equal(device(''), 'other');
  });

  test('installer : offre selon l\'appareil, rien une fois installé ni dans l\'app', () => {
    assert.equal(offer({ device: 'other', prompt: true }), 'prompt', 'Chrome, Edge, Android : un clic');
    assert.equal(offer({ device: 'other', prompt: false }), null, 'Firefox : rien');
    assert.equal(offer({ device: 'mac-safari' }), 'dock');
    assert.equal(offer({ device: 'iphone', prompt: true }), 'app-iphone', 'iPhone : l\'appli native, jamais l\'installation');
    assert.equal(offer({ device: 'ipad' }), 'app-ipad');
    for (const d of ['other', 'mac-safari', 'iphone', 'ipad']) {
      assert.equal(offer({ device: d, prompt: true, standalone: true }), null, `${d} installé`);
      assert.equal(offer({ device: d, prompt: true, hosted: true }), null, `${d} dans l'app`);
    }
    assert.equal(run('DESK_INSTALL_APP_TEXT["app-iphone"]'), 'Sur iPhone, utilise l\'onglet Coach de l\'appli MDLF Training.');
    assert.equal(run('DESK_INSTALL_APP_TEXT["app-ipad"]'), 'Sur iPad, ouvre l\'appli MDLF Training › Coach › Mode grand écran : c\'est ce même site, dans l\'appli.');
  });

  const png = f => { const b = fs.readFileSync(path.join(ROOT, f)); assert.equal(b.toString('latin1', 1, 4), 'PNG', f); return { w: b.readUInt32BE(16), h: b.readUInt32BE(20), alpha: b[25] === 6 }; };

  test('installer : manifeste du site (nom, adresses relatives au site, icônes 192, 512 et maskable)', () => {
    const m = JSON.parse(read('coach-web/manifest.webmanifest'));
    assert.equal(m.name, 'MDLF Coach');
    assert.equal(m.short_name, 'MDLF Coach');
    assert.equal(m.display, 'standalone');
    // « ./ » à côté du manifeste : https://coach.mdlf.app/ en ligne, /coach-web/ dans les tests
    assert.equal(new URL(m.start_url, 'https://coach.mdlf.app/manifest.webmanifest').href, 'https://coach.mdlf.app/');
    assert.equal(new URL(m.scope, 'https://coach.mdlf.app/manifest.webmanifest').href, 'https://coach.mdlf.app/');
    assert.equal(new URL(m.id, 'https://coach.mdlf.app/manifest.webmanifest').href, 'https://coach.mdlf.app/');
    assert.equal(m.background_color, '#000000');
    const sizes = m.icons.map(i => `${i.sizes} ${i.purpose}`).sort();
    assert.deepEqual(sizes, ['192x192 any', '512x512 any', '512x512 maskable']);
    for (const i of m.icons) {
      const p = png(`coach-web/${i.src}`);
      assert.equal(`${p.w}x${p.h}`, i.sizes, i.src);
    }
    assert.deepEqual(png('coach-web/icons/apple-touch-icon.png'), { w: 180, h: 180, alpha: false }, 'Apple : opaque, coins crème');
    assert.equal(png('coach-web/icons/icon-maskable-512.png').alpha, false, 'maskable : opaque');
    const html = read('coach-web/index.html');
    for (const tag of ['<link rel="manifest" href="manifest.webmanifest">', '<link rel="apple-touch-icon" href="icons/apple-touch-icon.png">'])
      assert.ok(html.includes(tag), tag);
  });

  test('installer : service worker, le réseau d\'abord et rien des élèves en cache', () => {
    const sw = read('coach-web/sw.js');
    assert.match(sw, /req\.mode === 'navigate'/);
    assert.match(sw, /respondWith\(fetch\(req\)\.catch/, 'réseau d\'abord');
    assert.doesNotMatch(sw, /cache\.put|\.put\(/, 'aucune réponse du réseau gardée');
    assert.match(sw, /const FILES = \['offline\.html', 'css\/offline\.css'\];/, 'seule la page hors ligne est gardée');
    assert.doesNotMatch(read('coach-web/offline.html'), /<script/, 'page hors ligne sans script');
    assert.equal(read('coach-web/js/desk/install.js').match(/serviceWorker\.register\('sw\.js', \{ scope: '\.\/' \}\)/g)?.length, 1);
  });

  test('installer : CSP, worker-src et manifest-src au site seul, identiques dans la page et les en-têtes', () => {
    const meta = read('coach-web/index.html').match(/<meta http-equiv="Content-Security-Policy" content="([^"]+)">/)[1];
    const header = JSON.parse(read('coach-web/vercel.json')).headers[0].headers.find(h => h.key === 'Content-Security-Policy').value;
    for (const p of [meta, header]) {
      assert.match(p, /(^|; )worker-src 'self'(;|$)/);
      assert.match(p, /(^|; )manifest-src 'self'(;|$)/);
      assert.match(p, /(^|; )img-src 'self' data: blob:(;|$)/);
    }
    assert.equal(header, `${meta}; frame-ancestors 'none'`);
  });

  test('site publié : construction arrêtée si la CSP de l\'en-tête diverge de celle de la page', () => {
    const html = read('coach-web/index.html'), conf = JSON.parse(read('coach-web/vercel.json'));
    assert.doesNotMatch(siteWithoutMetaCsp(html, conf), /http-equiv/);
    const bad = structuredClone(conf);
    bad.headers[0].headers.find(h => h.key === 'Content-Security-Policy').value += '; img-src *';
    assert.throws(() => siteWithoutMetaCsp(html, bad), /CSP de l'en-tête/);
  });

  test('installer : construction, fichiers d\'installation sur le site, ni fichiers ni balises dans la copie de l\'app', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'coach-inst-'));
    try {
      const site = path.join(tmp, 'site'), emb = path.join(tmp, 'emb');
      buildCoachWeb(site, { headers: 'pages' });
      for (const f of [...INSTALL_FILES, 'icons/icon-192.png', 'icons/icon-512.png', 'icons/icon-maskable-512.png', 'icons/apple-touch-icon.png', 'icons/favicon-32.png', 'favicon.ico'])
        assert.ok(fs.existsSync(path.join(site, f)), f);
      assert.ok(!fs.readdirSync(path.join(site, 'icons')).some(f => f.startsWith('source-')), 'sources des icônes jamais publiées');
      assert.match(fs.readFileSync(path.join(site, 'index.html'), 'utf8'), /<link rel="manifest"/);
      assert.match(fs.readFileSync(path.join(site, '_headers'), 'utf8'), /worker-src 'self'/);
      // Site publié : CSP dans l'en-tête seulement (une balise meta empêche Chrome de charger les scripts en parallèle,
      // 5 à 7 s, campagne du 07/12) ; en-tête complet, frame-ancestors compris
      assert.doesNotMatch(fs.readFileSync(path.join(site, 'index.html'), 'utf8'), /http-equiv="Content-Security-Policy"/);
      const meta = read('coach-web/index.html').match(/<meta http-equiv="Content-Security-Policy" content="([^"]+)">/)[1];
      assert.ok(fs.readFileSync(path.join(site, '_headers'), 'utf8').includes(`  Content-Security-Policy: ${meta}; frame-ancestors 'none'\n`), 'CSP complète dans _headers');
      buildCoachWeb(emb, { headers: 'none' });
      for (const f of [...INSTALL_FILES, 'icons', 'favicon.ico']) assert.ok(!fs.existsSync(path.join(emb, f)), `copie embarquée : ${f}`);
      const h = fs.readFileSync(path.join(emb, 'index.html'), 'utf8');
      assert.doesNotMatch(h, /rel="(manifest|icon|apple-touch-icon)"/);
      assert.match(h, /<meta http-equiv="Content-Security-Policy" content="[^"]+">/, 'copie embarquée (sans en-têtes HTTP) : balise gardée');
    } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
  });
}
