// ═══════════════════════════════════════════════════════════
//  Vitrine mdlf.app (web-public/index.html) : contrastes WCAG mesurés dans les deux thèmes (campagne du 07/12/2026 :
//  .sub à 3,28:1 et liens #007aff à 3,59:1 sur #f2f2f7 en clair), un seul orange (le bouton plein, comme l'app),
//  favicon et icônes du logo M ; /favicon.ico aussi sur le site du coach.
// ═══════════════════════════════════════════════════════════
import fs from 'node:fs';
import path from 'node:path';

export default function ({ test, assert, ROOT }) {
  const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
  const bytes = f => fs.readFileSync(path.join(ROOT, f));
  const html = read('web-public/index.html');
  const vars = src => Object.fromEntries([...src.matchAll(/--([\w-]+):\s*([^;]+);/g)].map(m => [m[1], m[2].trim()]));
  const light = vars(html.match(/:root \{([^}]*)\}/)[1]);
  const dark = { ...light, ...vars(html.match(/@media \(prefers-color-scheme: dark\) \{ :root \{([^}]*)\}/)[1]) };
  const rgb = (c, theme) => {
    if (c.startsWith('var(')) return rgb(theme[c.slice(6, -1)], theme);
    if (/^#[0-9a-f]{3}$/i.test(c)) c = `#${[...c.slice(1)].map(x => x + x).join('')}`;
    if (c.startsWith('#')) return { c: [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16)), a: 1 };
    const m = c.match(/^rgba\((\d+),\s*(\d+),\s*(\d+),\s*([\d.]+)\)$/);
    assert.ok(m, `couleur non lue : ${c}`);
    return { c: m.slice(1, 4).map(Number), a: Number(m[4]) };
  };
  // Couleur posée sur un fond opaque (texte semi-transparent d'iOS)
  const over = (fg, bg) => fg.c.map((v, i) => v * fg.a + bg.c[i] * (1 - fg.a));
  const L = c => { const x = c.map(v => v / 255).map(v => v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4); return 0.2126 * x[0] + 0.7152 * x[1] + 0.0722 * x[2]; };
  const cr = (fg, bg, theme) => { const b = rgb(bg, theme), f = over(rgb(fg, theme), b); const x = L(f), y = L(b.c); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };

  test('vitrine : texte secondaire, liens et bouton à 4,5:1 au moins, en clair et en sombre', () => {
    for (const [name, t] of [['clair', light], ['sombre', dark]]) {
      for (const bg of ['var(--bg)', 'var(--cell)']) {
        assert.ok(cr('var(--label2)', bg, t) >= 4.5, `${name} : .sub sur ${bg} ${cr('var(--label2)', bg, t).toFixed(2)}:1`);
        assert.ok(cr('var(--link)', bg, t) >= 4.5, `${name} : liens sur ${bg} ${cr('var(--link)', bg, t).toFixed(2)}:1`);
      }
      assert.ok(cr('#ffffff', 'var(--fill)', t) >= 4.5, `${name} : texte blanc du bouton ${cr('#ffffff', 'var(--fill)', t).toFixed(2)}:1`);
    }
    assert.match(html, /\.sub \{ color: var\(--label2\);/);
    assert.match(html, /a \{ color: var\(--link\); text-decoration: underline; \}/, 'liens dans la couleur du texte, soulignés');
    assert.match(html, /button \{[^}]*background: var\(--fill\); color: #fff;/);
  });

  test('vitrine : un seul orange (celui des boutons pleins de l\'app), plus de bleu iOS', () => {
    assert.doesNotMatch(html, /#007aff|#0a84ff|--tint/i);
    const sobre = read('css/theme-sobre.css');
    assert.equal(light.fill.toUpperCase(), sobre.match(/body\.light \{[^}]*--tint-fill:\s*(#[0-9A-Fa-f]{6})/)[1].toUpperCase(), 'orange du clair = app');
    assert.equal(dark.fill.toUpperCase(), sobre.match(/:root \{[^}]*--tint-fill:\s*(#[0-9A-Fa-f]{6})/)[1].toUpperCase(), 'orange du sombre = app');
  });

  test('vitrine et site du coach : favicon.ico et icônes du logo M', () => {
    const ico = f => { const b = bytes(f); return b.length > 1000 && b.readUInt16LE(0) === 0 && b.readUInt16LE(2) === 1 && b.readUInt16LE(4) >= 2; };
    assert.ok(ico('web-public/favicon.ico'), 'web-public/favicon.ico (16, 32, 48 px)');
    assert.ok(ico('coach-web/favicon.ico'), 'coach-web/favicon.ico');
    for (const f of ['icon.svg', 'apple-touch-icon.png']) assert.ok(bytes(`web-public/${f}`).equals(bytes(f)), `web-public/${f} identique à la racine (scripts/brand-icons.py)`);
    for (const tag of ['<link rel="icon" href="/favicon.ico" sizes="48x48">', '<link rel="icon" href="/icon.svg" type="image/svg+xml">', '<link rel="apple-touch-icon" href="/apple-touch-icon.png">'])
      assert.ok(html.includes(tag), tag);
    // img-src 'self' de la vitrine : les icônes viennent du site
    assert.match(read('web-public/vercel.json'), /img-src 'self'/);
  });
}
