// QR codes partageables (js/core/qr.js, js/data/invite-links.js, docs/PARRAINAGE.md « Liens d'invitation et QR codes ») :
// chaque QR est relu par un vrai décodeur (jsQR 1.4.0, Apache 2.0, figé dans tests/vendor/jsqr/, jamais servi par l'app),
// y compris avec le carré du logo posé au centre (blanc ou noir : le pire des cas) ; liens écrits et relus.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

export const JSQR_SHA256 = 'bc40c8a15196236b2314db0856f72ca0b49980cd5413b8c852a7349f5fee0859';

export default function ({ test, run, assert, ROOT }) {
  const jsqrFile = path.join(ROOT, 'tests/vendor/jsqr/jsQR.js');
  const jsQR = createRequire(import.meta.url)(jsqrFile);
  const matrix = (text, ecl) => run(`(() => { const m = qrMatrix(${JSON.stringify(text)}, ${JSON.stringify(ecl)}); return m && JSON.stringify(m); })()`);
  const logoModules = n => run(`qrLogoModules(${n})`);

  // Matrice → pixels RGBA (scale px par module, marge de 4 modules) ; logo : carré central repeint (blanc ou noir)
  function decode(m, { scale = 4, logo = null } = {}) {
    const n = m.length, q = 4, side = (n + 2 * q) * scale, px = new Uint8ClampedArray(side * side * 4).fill(255);
    const k = logo ? logoModules(n) : 0, lo = (n - k) / 2;
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      const inLogo = k && x >= lo && x < lo + k && y >= lo && y < lo + k;
      const dark = inLogo ? logo === 'black' : m[y][x];
      if (!dark) continue;
      for (let dy = 0; dy < scale; dy++) for (let dx = 0; dx < scale; dx++) {
        const i = (((y + q) * scale + dy) * side + (x + q) * scale + dx) * 4;
        px[i] = px[i + 1] = px[i + 2] = 0;
      }
    }
    return jsQR(px, side, side, { inversionAttempts: 'dontInvert' });
  }

  test('QR : décodeur de test jsQR figé (empreinte sha256, licence Apache 2.0)', () => {
    assert.equal(crypto.createHash('sha256').update(fs.readFileSync(jsqrFile)).digest('hex'), JSQR_SHA256);
    assert.match(fs.readFileSync(path.join(ROOT, 'tests/vendor/jsqr/LICENSE'), 'utf8'), /Apache License/);
    // Jamais dans l'app ni sur les sites : seulement les tests
    for (const page of ['index.html', 'coach-web/index.html', 'web-public/index.html', 'web-public/lien.html']) {
      assert.doesNotMatch(fs.readFileSync(path.join(ROOT, page), 'utf8'), /jsqr/i, `${page} ne charge pas jsQR`);
    }
  });

  test('QR : chaque niveau de correction et chaque version 1 à 10, relus par le décodeur', () => {
    // Longueurs choisies pour passer par toutes les versions (capacités en octets de la norme, tableau 7)
    const cases = { L: [1, 17, 32, 53, 78, 106, 134, 154, 192, 230, 271], M: [1, 14, 26, 42, 62, 84, 106, 122, 152, 180, 213],
      Q: [1, 11, 20, 32, 46, 60, 74, 86, 108, 130, 151], H: [1, 7, 14, 24, 34, 44, 58, 64, 84, 98, 119] };
    for (const [ecl, lens] of Object.entries(cases)) {
      lens.forEach((len, i) => {
        const text = `https://mdlf.app/${'x'.repeat(len)}`.slice(0, len);
        const m = JSON.parse(matrix(text, ecl));
        const r = decode(m);
        assert.ok(r, `${ecl}, ${len} octets : lu`);
        assert.equal(r.data, text, `${ecl}, ${len} octets : même texte`);
        if (i > 0) assert.equal(m.length, i * 4 + 17, `${ecl}, ${len} octets : plus grand qui tient en version ${i}`);
      });
      assert.equal(matrix('x'.repeat(lens[10] + 1), ecl), null, `${ecl} : trop long pour la version 10, refusé`);
    }
    assert.equal(matrix('x', 'Z'), null, 'niveau inconnu : refusé');
  });

  test('QR d\'invitation : correction H, logo au centre (blanc ou noir dessous), lien relu à l\'identique', () => {
    const links = [run(`coachInviteLink('K7M2-QX9P-R4TD')`), run(`coachInviteLink('k7m2qx9p')`), run(`friendInviteLink('lea.martin_92')`),
      run(`friendInviteLink('abc')`), run(`friendInviteLink('a'.repeat(20))`), run(`inviteLink('referral', 'lucas')`)];
    assert.deepEqual(links.slice(0, 3), ['https://mdlf.app/c/K7M2QX9PR4TD', 'https://mdlf.app/c/K7M2QX9P', 'https://mdlf.app/p/lea.martin_92']);
    assert.equal(links[5], 'https://mdlf.app/r/LUCAS');
    for (const link of links) {
      const m = JSON.parse(matrix(link, 'H'));
      assert.ok(m.length <= 37, `${link} : version 5 au plus (assez gros sur l'affiche)`);
      assert.ok(logoModules(m.length) ** 2 / (m.length ** 2) < 0.06, 'logo : moins de 6 % des modules');
      for (const logo of [null, 'white', 'black']) for (const scale of [3, 6]) {
        const r = decode(m, { logo, scale });
        assert.ok(r, `${link}, logo ${logo}, ${scale} px : lu`);
        assert.equal(r.data, link, `${link}, logo ${logo} : même lien`);
      }
    }
  });

  test('QR : SVG noir sur blanc, logo seulement en correction H, sans style en ligne (CSP)', () => {
    const plain = run(`qrSvg('https://mdlf.app/c/K7M2QX9PR4TD', 'QR code', { logo: 'icon-192.png' })`);
    assert.doesNotMatch(plain, /<image/, 'correction M : jamais de logo');
    const withLogo = run(`qrSvg('https://mdlf.app/c/K7M2QX9PR4TD', 'QR code <b>', { ecl: 'H', logo: 'icon-192.png' })`);
    assert.match(withLogo, /<image href="icon-192.png"/);
    assert.match(withLogo, /aria-label="QR code &lt;b&gt;"/, 'libellé échappé');
    assert.doesNotMatch(withLogo, /style=/);
    // Les couleurs du QR ne suivent pas le thème : tokens fixes, jamais redéfinis en clair
    const base = fs.readFileSync(path.join(ROOT, 'css/base.css'), 'utf8');
    assert.equal((base.match(/--qr-paper:/g) || []).length, 1, '--qr-paper défini une seule fois');
    assert.match(base, /--qr-paper: #FFFFFF; --qr-ink: #000000;/);
  });

  test('liens d\'invitation : relus seulement s\'ils ont exactement la forme écrite', () => {
    const parse = u => JSON.stringify(run(`parseInviteLink(${JSON.stringify(u)})`));
    assert.equal(parse('https://mdlf.app/c/K7M2QX9PR4TD'), '{"kind":"coach","value":"K7M2QX9PR4TD"}');
    assert.equal(parse('https://www.mdlf.app/c/k7m2-qx9p-r4td/'), '{"kind":"coach","value":"K7M2QX9PR4TD"}', 'www, minuscules, tirets, / final');
    assert.equal(parse('https://MDLF.app/p/Lea.Martin_92'), '{"kind":"friend","value":"lea.martin_92"}');
    assert.equal(parse('https://mdlf.app/r/lucas'), '{"kind":"referral","value":"LUCAS"}');
    for (const bad of ['http://mdlf.app/c/K7M2QX9PR4TD', 'https://mdlf.app.evil.com/c/K7M2QX9PR4TD', 'https://evil.com/c/K7M2QX9PR4TD',
      'https://mdlf.app:8443/c/K7M2QX9PR4TD', 'https://x@mdlf.app/c/K7M2QX9PR4TD', 'https://mdlf.app/c/K7M2QX9PR4TD/plus',
      'https://mdlf.app/c/K7M2QX9PR4T', 'https://mdlf.app/c/IIII0000OOOO', 'https://mdlf.app/x/K7M2QX9PR4TD', 'https://mdlf.app/p/a',
      'https://mdlf.app/p/%E0%A4%A', 'https://mdlf.app/p/..', 'https://mdlf.app/p/<script>', 'javascript:alert(1)', '', null]) {
      assert.equal(parse(bad), 'null', `refusé : ${bad}`);
    }
    // Rien de privé : ni identifiant de compte, ni nom ; un code ou un pseudo seulement
    assert.equal(run(`coachInviteLink('pas un code')`), '');
    assert.equal(run(`friendInviteLink('Léa Martin')`), '');
  });

  test('QR : l\'app ne fait rien seule à l\'ouverture d\'un lien (un toucher pour rejoindre, suivre ou valider)', () => {
    const src = fs.readFileSync(path.join(ROOT, 'js/features/invite-open.js'), 'utf8');
    assert.doesNotMatch(src, /coachJoin\(|socialRequestFollow|referralApply/, 'jamais d\'adhésion, d\'abonnement ou de parrainage directs');
    const coachUi = fs.readFileSync(path.join(ROOT, 'js/features/coach-ui.js'), 'utf8').split('async function coachJoinFromLink')[1].split('\n}\n')[0];
    assert.match(coachUi, /coachPreview\(code\)/, 'code vérifié par le serveur (révoqué ou expiré : refusé)');
    assert.match(coachUi, /navigate\(makeRoute\('coach-join', code\)\)/, 'puis l\'aperçu, où « Accepter » reste à toucher');
  });
}
