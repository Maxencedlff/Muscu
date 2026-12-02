// Juridique : lettre d'information (logique pure de js/data/newsletter.js, accord avec la migration et
// le faux serveur), pages juridiques (liens, ancres, aucun script, emplacements à compléter listés),
// prix des Conditions de vente identiques au contrat (docs/PAYANT_V1.md).
import fs from 'node:fs';
import path from 'node:path';

const PAGES = ['privacy.html', 'mentions-legales.html', 'cgu.html', 'cgv.html', 'suppression-compte.html'];

// Parité des deux langues d'une page juridique : le français (avant <hr>) fait foi, l'anglais (après) le traduit
// section par section. Comparés : nombre de sections, ancres (X → X-en), structure (p, li, h2, h3, listes, tableaux),
// chiffres (durées, prix, SIRET, articles, dates ; « 1 032,5 » et « 1,032.5 » valent 1032.5), e-mails, liens
// externes et liens internes (#X → #X-en, page.html → page.html#en). Rend la liste des écarts, vide si fidèle.
const plainText = s => s.replace(/<[^>]+>/g, ' ').replace(/&nbsp;|&#160;| | /g, ' ').replace(/&amp;/g, '&');
export function legalNumbers(html) {
  const t = plainText(html).replace(/(\d)\s+(?=\d)/g, '$1').replace(/(\d),(?=\d{3}(?!\d))/g, '$1').replace(/(\d),(?=\d)/g, '$1.');
  return (t.match(/\d+(?:\.\d+)*/g) || []).sort();
}
const legalSections = part => part.split(/<section\b/).slice(1).map(s => s.slice(0, s.indexOf('</section>')));
export function legalParity(html) {
  const cut = html.indexOf('<hr>');
  const fr = legalSections(html.slice(0, cut)), en = legalSections(html.slice(cut)), out = [];
  if (fr.length !== en.length) out.push(`sections : ${fr.length} en français, ${en.length} en anglais`);
  const ids = s => [...s.matchAll(/\bid="([^"]+)"/g)].map(m => m[1]);
  const tags = s => (s.match(/<(p|li|h2|h3|tr|ul|ol|table)\b/g) || []).join('');
  const mails = s => [...s.matchAll(/[\w.+-]+@[\w-]+\.[\w.]+/g)].map(m => m[0]).sort();
  const ext = s => [...s.matchAll(/href="(https?:[^"]+)"/g)].map(m => m[1]).sort();
  const int = s => [...s.matchAll(/href="([a-z-]+\.html)?(#[\w-]+)?"/g)].map(m => [m[1] || '', m[2] || '']);
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  fr.forEach((f, i) => {
    const e = en[i]; if (e == null) return;
    const h = (f.match(/<h2[^>]*>([^<]*)/) || [])[1] || `section ${i + 1}`;
    if (!same(ids(f).map(x => `${x}-en`), ids(e))) out.push(`${h} : ancres ${ids(f)} / ${ids(e)}`);
    if (tags(f) !== tags(e)) out.push(`${h} : structure ${tags(f)} / ${tags(e)}`);
    if (!same(legalNumbers(f), legalNumbers(e))) out.push(`${h} : chiffres [${legalNumbers(f)}] / [${legalNumbers(e)}]`);
    if (!same(mails(f), mails(e))) out.push(`${h} : e-mails ${mails(f)} / ${mails(e)}`);
    if (!same(ext(f), ext(e))) out.push(`${h} : liens externes ${ext(f)} / ${ext(e)}`);
    const want = int(f).map(([p, a]) => p + (a ? `${a}-en` : (p ? '#en' : ''))), got = int(e).map(([p, a]) => p + a);
    if (!same(want, got)) out.push(`${h} : liens internes attendus ${want} / ${got}`);
  });
  return out;
}

export default function ({ test, run, assert, sameJSON, ROOT }) {
  const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');

  test('confidentialité : photos de bilan nommées comme dans l\'app, traduites dans la version anglaise', () => {
    const page = read('privacy.html'), en = page.slice(page.indexOf('lang="en"') > 0 ? page.indexOf('lang="en"') : page.indexOf('Without an account, MDLF Training'));
    assert.ok(page.includes('Social › Mon coach › Photos de bilan'), 'FR : chemin de l\'app');
    assert.ok(en.includes('“Photos de bilan” (progress check photos)') && en.includes('(“Photos de bilan” in the app)'), 'EN : libellé de l\'app, traduit entre parenthèses');
    assert.ok(en.includes('“Envoyer cette photo”, Send this photo') && en.includes('(Your coach will see this photo.'), 'EN : boutons et phrase de l\'app, traduits');
    for (const ui of ['Photos de bilan', 'Envoyer cette photo']) assert.ok(read('js/features/coach-photos-ui.js').includes(ui), `libellé « ${ui} » toujours dans l'app`);
  });

  test('confidentialité : sauvegardes chiffrées de la base annoncées (90 jours chez GitHub, copies locales), FR et EN', () => {
    const page = read('privacy.html'), cut = page.indexOf('<hr>'), fr = page.slice(0, cut), en = page.slice(cut);
    const wf = read('.github/workflows/sauvegarde-base.yml');
    const days = Number(wf.match(/retention-days:\s*(\d+)/)[1]);
    assert.equal(days, 90, 'durée du workflow');
    assert.ok(fr.includes(`pendant <strong>${days} jours</strong>`) && en.includes(`for <strong>${days} days</strong>`), 'durée de 90 jours annoncée (FR et EN)');
    assert.ok(/chiffrée<\/strong> \(AES-256\)/.test(fr) && /encrypted<\/strong> \(AES-256\)/.test(en), 'chiffrement annoncé');
    assert.ok(/--cipher-algo AES256/.test(wf), 'le workflow chiffre bien en AES-256');
    assert.ok(fr.includes('<strong>GitHub</strong> (GitHub, Inc.') && en.includes('<strong>GitHub</strong> (GitHub, Inc.'), 'GitHub nommé comme sous-traitant');
    assert.ok(fr.includes('Data Privacy Framework') && en.includes('Data Privacy Framework'), 'transfert hors UE encadré');
    assert.ok(fr.includes('30 dernières copies') && en.includes('last 30 copies'), 'copies chiffrées sur le poste de l\'éditeur');
    assert.ok(/GitHub, Inc\. \(sauvegardes chiffrées de la base/.test(fr) && /GitHub, Inc\. \(encrypted database backups/.test(en), 'GitHub dans la liste des hébergeurs');
    // Après la suppression du compte : plus « effacé partout », mais présent jusqu'à l'expiration des sauvegardes
    assert.ok(/Elles restent seulement dans les sauvegardes chiffrées faites avant[^<]*au plus tard 90 jours/.test(fr), 'FR : ce qui reste après suppression');
    assert.ok(/remains only in the encrypted backups made before[^<]*at most 90 days/.test(en), 'EN : what remains after deletion');
    assert.ok(!/quelques jours la ligne d'une photo|for a few days \(its day/.test(page), 'plus de « quelques jours » pour les sauvegardes');
    assert.ok(page.includes('id="sauvegardes"') && page.includes('id="sauvegardes-en"'), 'ancres FR et EN');
    // Date de mise à jour, FR et EN, identiques
    assert.ok(fr.includes('mise à jour le 1er décembre 2026') && en.includes('updated December 1, 2026'), 'date du 01/12/2026 (relecture RGPD : durées, bases légales, journaux techniques)');
    // Import d'un programme : les corrections retenues sont copiées sur le compte, et dites (audit M3)
    assert.ok(fr.includes('les corrections retenues à l\'import d\'un programme (mots lus et nom de l\'exercice') && en.includes('the corrections kept when importing a program (the words read and the exercise name'), 'corrections retenues, FR et EN');
    // Site du coach : session gardée dans le navigateur, « Rester connecté » cochée par défaut (26/11/2026), 90 jours,
    // à décocher sur un ordinateur partagé (FR et EN)
    assert.ok(fr.includes('id="session-site-coach"') && en.includes('id="session-site-coach-en"'), 'session du site du coach, FR et EN');
    const plain = t => t.replace(/&nbsp;/g, ' ').replace(/<[^>]+>/g, '');
    assert.ok(/Rester connecté sur cet ordinateur » est cochée par défaut[^.]*localStorage[^.]*90 jours[^]*?Sur un ordinateur partagé, décoche-la/.test(plain(fr)), 'FR : rester connecté');
    assert.ok(/Stay signed in on this computer\) box is ticked by default[^.]*localStorage[^.]*90 days[^]*?On a shared computer, untick it/.test(plain(en)), 'EN : stay signed in');
    assert.ok(!/décochée par défaut, à réserver|unticked by default, for your/.test(page), 'plus de « décochée par défaut » pour le site du coach');
    // Bilans (audit du site coach, B2) : section FR et EN, données de santé, art. 9, cycle et 18 ans, conservation
    assert.ok(page.includes('id="bilans"') && page.includes('id="bilans-en"'), 'section Bilans, FR et EN');
    assert.ok(/9[^<]{0,12}2[^<]{0,6}a/.test(fr) && /18 ans/.test(fr) && /24 mois/.test(fr) && /24 months/.test(en), 'bilans : art. 9, 18 ans, 24 mois');
    assert.ok(fr.includes('id="accord-coach"') && fr.includes('Ma coach') && en.includes('Coach wording'), 'accord du mot coach dit (FR et EN)');
  });

  // Relecture RGPD du 01/12/2026 (écarts 9.1 à 9.11) : chaque durée annoncée est celle du code
  test('confidentialité : durées annoncées = durées du serveur (demande coach, badge, visio, purges horaires), FR et EN', () => {
    const page = read('privacy.html'), cut = page.indexOf('<hr>'), fr = page.slice(0, cut), en = page.slice(cut);
    const mig = read('supabase/migrations/20261203050000_rgpd_durees.sql');
    const purge = mig.slice(mig.indexOf('create function private.rgpd_purge()'), mig.indexOf('revoke all on function private.visio_relay_estimate_gb()'));
    for (const [table, d] of [['public.error_reports', '90 days'], ['private.plan_ai_calls', '70 days'], ['private.plan_ai_cache', '30 days'],
      ['private.coach_tier_log', '30 days'], ['private.identity_events', '30 days'], ['public.appstore_notifications', '30 days'],
      ['private.social_rate', '7 days'], ['private.push_outbox', '7 days'], ['private.coach_web_orphans', '30 days'],
      ['auth.audit_log_entries', '90 days']]) {
      assert.ok(new RegExp(`delete from ${table.replace('.', '\\.')} \\w+ where \\w+\\.\\w+ < now\\(\\) - interval '${d}'`).test(purge), `${table} : ${d} dans la purge horaire`);
    }
    assert.ok(/delete from auth\.sessions s\s+where greatest\(s\.created_at, s\.updated_at, s\.refreshed_at at time zone 'UTC'\) < now\(\) - interval '90 days'/.test(purge), 'sessions : 90 jours sans usage');
    assert.ok(fr.includes('une session qui n\'a pas servi depuis <strong>90 jours</strong>') && en.includes('a session unused for <strong>90 days</strong>'), 'sessions : texte');
    assert.ok(/cron\.schedule\('purge-rgpd-horaire', '11 \* \* \* \*'/.test(mig), 'purge lancée chaque heure');
    assert.ok(/coach_requests r\s+where r\.status in \('rejected', 'revoked'\) and r\.decided_at < now\(\) - interval '1 year'/.test(purge), 'demande coach : 1 an après refus ou retrait');
    assert.ok(fr.includes('puis 1 an après un refus ou un retrait du rôle') && en.includes('then 1 year after a refusal or removal of the role'), 'demande coach : texte');
    assert.ok(/c\.status = 'removed' and c\.removed_at < now\(\) - interval '1 year'/.test(purge), 'badge retiré : 1 an');
    assert.ok(fr.includes('la déclaration est gardée <strong>1 an</strong> après ce retrait') && en.includes('the declaration is kept for <strong>1 year</strong> after that removal'), 'badge : texte');
    assert.ok(/visio_turn_grants g\s+where g\.at < now\(\) - interval '30 days'/.test(mig) && !/40 days/.test(mig.replace(/--.*$/gm, '')), 'relais de la visio : 30 jours');
    assert.ok(fr.includes('cette note n\'est plus liée à ton compte dès que l\'appel est effacé') && en.includes('no longer linked to your account as soon as the call is erased'), 'relais : texte');
    // Écarts 9.1, 9.8, 9.10 : sauvegardes faites chez GitHub (en clair le temps de la fabrication), journaux, bases, droits
    assert.ok(!/seul l'éditeur détient|only the publisher holds|ne peut pas la lire|cannot read it/.test(page), 'plus de « clé que seul l\'éditeur détient »');
    assert.ok(fr.includes('confiée à GitHub comme secret de ce service') && en.includes('entrusted it to GitHub as a secret of that service'), 'phrase secrète chez GitHub : dit');
    assert.ok(fr.includes('<strong>Jamais d\'extraction en clair</strong>') && en.includes('<strong>Never an export in clear</strong>'), 'règle : jamais d\'export en clair');
    assert.ok(fr.includes('id="journaux"') && en.includes('id="journaux-en"') && fr.includes('id="bases-legales"') && en.includes('id="bases-legales-en"'), 'journaux techniques et bases légales, FR et EN');
    assert.ok(/limitation, portabilité/.test(fr) && /restriction, portability/.test(en) && /article 85/.test(fr) && /article 85/.test(en), 'droits : limitation, portabilité, directives après le décès');
    assert.equal((fr.match(/consentement explicite \(RGPD, article 9\.2\.a\), enregistré sur le serveur avec sa date/g) || []).length >= 3, true, 'poids, mensurations, diète : base légale 9.2.a');
    assert.ok(/Supabase Pte\. Ltd\. est une société de Singapour/.test(fr) && /Supabase Pte\. Ltd\. is a Singapore company/.test(en), 'transfert de Supabase dit');
    const ml = read('mentions-legales.html');
    assert.ok((ml.match(/GitHub, Inc\./g) || []).length === 2, 'mentions légales : GitHub cité (FR et EN)');
  });

  // Règle « jamais d'export en clair » (docs/SAUVEGARDES.md) : un script qui extrait la base chiffre ce qu'il écrit
  test('jamais d\'export en clair : tout script qui extrait la base chiffre, et n\'expose que du .gpg', () => {
    const files = [];
    const walk = d => { for (const e of fs.readdirSync(path.join(ROOT, d), { withFileTypes: true })) {
      const f = path.join(d, e.name);
      if (e.isDirectory()) walk(f); else if (/\.(sh|mjs|js|py|ya?ml)$/.test(e.name)) files.push(f);
    } };
    for (const d of ['scripts', 'tools', '.github/workflows']) walk(d);
    const DUMP = /\b(pg_dump|pg_dumpall)\b|\\copy\b|\bcopy\s*\([^)]*\)\s*to\b/i;
    const dumpers = files.filter(f => f !== path.join('.github', 'workflows', 'tests.yml'))
      .filter(f => DUMP.test(read(f).split('\n').filter(l => !/^\s*(#|\/\/)/.test(l)).join('\n')));
    assert.ok(dumpers.includes(path.join('.github', 'workflows', 'sauvegarde-base.yml')), `la sauvegarde est vue par la garde (${dumpers})`);
    for (const f of dumpers) {
      const src = read(f);
      assert.ok(/gpg[^\n]*--symmetric[^\n]*--cipher-algo AES256|gpg[^\n]*--cipher-algo AES256[^\n]*--symmetric/.test(src), `${f} : extrait la base sans gpg --symmetric AES256`);
      for (const m of src.matchAll(/upload-artifact@[\s\S]*?path:\s*(.+)/g)) assert.ok(/\.gpg$/.test(m[1].trim()), `${f} : artefact non chiffré (${m[1]})`);
    }
  });

  test('confidentialité : copie iCloud décrite sans poids, mensurations, repas ni sexe (règle 5.1.3(ii)), FR et EN', () => {
    const page = read('privacy.html'), cut = page.indexOf('<hr>'), fr = page.slice(0, cut), en = page.slice(cut);
    assert.ok(fr.includes('Cette copie iCloud ne contient ni ton poids, ni tes mensurations, ni les repas que tu coches, ni ton sexe'), 'FR');
    assert.ok(en.includes('This iCloud copy contains neither your body weight, nor your body measurements, nor the meals you tick, nor your sex'), 'EN');
    assert.ok(!/dans la copie iCloud de l'app et dans l'export|in the app's iCloud copy and in the export|dans la copie iCloud de l'app décrite ci-dessous et dans l'export|in the app's iCloud copy described below and in the export/.test(page), 'plus aucune promesse de ces données dans iCloud');
  });

  test('lettre : état du serveur nettoyé, inscrit seulement si le serveur le dit', () => {
    sameJSON(run('cleanNewsletterState({ subscribed: true, consented_at: "2026-10-31T10:00:00Z", version: "v1", has_email: true })'),
      { subscribed: true, consentedAt: Date.parse('2026-10-31T10:00:00Z'), version: 'v1', hasEmail: true });
    for (const raw of ['null', '"oui"', '[]', '{ subscribed: "true" }', '{ subscribed: 1 }', '{}', '{ has_email: "true" }', '{ has_email: 1 }']) {
      sameJSON(run(`cleanNewsletterState(${raw})`), { subscribed: false, consentedAt: null, version: null, hasEmail: false }, raw);
    }
    sameJSON(run('cleanNewsletterState({ subscribed: true, consented_at: "pas une date", version: "<b>" })'),
      { subscribed: true, consentedAt: null, version: null, hasEmail: false }, 'date et version invalides écartées, adresse non supposée');
  });

  test('lettre : état relu quand le compte change l\'écran Compte ouvert, sans relance en boucle', () => {
    const nr = (nl, user) => run(`newsletterNeedsRefresh(${JSON.stringify(nl)}, ${JSON.stringify(user)})`);
    const base = { userId: 'u1', state: null, loading: false, error: null };
    const st = (hasEmail) => ({ subscribed: false, consentedAt: null, version: null, hasEmail });
    assert.equal(nr(base, null), false, 'déconnecté');
    assert.equal(nr(base, { id: 'u1' }), true, 'connexion faite sur l\'écran : état inconnu');
    assert.equal(nr({ ...base, userId: null }, { id: 'u1' }), true, 'autre compte');
    assert.equal(nr({ ...base, loading: true }, { id: 'u1' }), false, 'lecture en cours');
    assert.equal(nr({ ...base, error: 'offline' }, { id: 'u1' }), false, 'après un échec : « Réessayer »');
    assert.equal(nr({ ...base, state: st(true) }, { id: 'u1', email: 'a@example.test' }), false, 'état connu');
    assert.equal(nr({ ...base, state: st(false) }, { id: 'u1', email: null }), false, 'Apple seul, rien de neuf');
    assert.equal(nr({ ...base, state: st(false) }, { id: 'u1', email: 'a@example.test' }), true, 'adresse ajoutée au compte');
  });

  test('lettre : erreurs du serveur et hors ligne reconnues, texte pour chacune', () => {
    assert.equal(run('newsletterErrorKind({ message: "rate_limited" })'), 'rate_limited');
    assert.equal(run('newsletterErrorKind({ message: "invalid_version" })'), 'invalid_version');
    assert.equal(run('newsletterErrorKind({ message: "no_email" })'), 'no_email');
    assert.match(run('newsletterErrorText("no_email")'), /Ajoute une connexion Google ou e-mail/);
    assert.equal(run('newsletterErrorKind({ message: "TypeError: Failed to fetch" })'), 'offline');
    assert.equal(run('newsletterErrorKind({ message: "boom" })'), 'server');
    assert.equal(run('newsletterErrorKind(null)'), null);
    for (const k of ['offline', 'rate_limited', 'not_found', 'signed_out', 'invalid_version', 'no_email', 'server', 'inconnu']) {
      assert.ok(run(`newsletterErrorText(${JSON.stringify(k)})`).length > 10, k);
    }
  });

  test('lettre : version du texte au format du serveur, texte de consentement clair', () => {
    const version = run('NEWSLETTER_CONSENT_VERSION'), text = run('NEWSLETTER_CONSENT_TEXT');
    assert.match(version, /^v\d{1,3}$/);
    const sql = read('supabase/migrations/20261031230000_newsletter.sql');
    assert.ok(sql.includes("'^v[0-9]{1,3}$'"), 'même contrôle de version côté serveur');
    assert.ok(/désinscrire à tout moment/.test(text) && /e-mail/.test(text), 'retrait du consentement annoncé');
    // Le texte exact de la version en cours est consigné dans le contrat
    const doc = read('docs/NEWSLETTER.md');
    assert.ok(doc.includes(text), 'texte de la version en cours absent de docs/NEWSLETTER.md');
    assert.ok(doc.includes(`| ${version} |`), 'version absente du tableau des versions');
    // Texte anglais : sa propre version (le serveur ne garde que la version), consignée elle aussi
    const en = JSON.parse(run('JSON.stringify(NEWSLETTER_CONSENT_EN)'));
    assert.match(en.version, /^v\d{1,3}$/);
    assert.notEqual(en.version, version, 'version distincte du texte français');
    assert.ok(doc.includes(`| ${en.version} |`) && doc.includes(en.text), 'texte anglais absent de docs/NEWSLETTER.md');
  });

  test('lettre : mêmes RPC dans la migration, le faux serveur, l\'app et le contrat', () => {
    const sql = read('supabase/migrations/20261031230000_newsletter.sql');
    const fake = read('tests/fake_account.py'), app = read('js/data/newsletter.js'), doc = read('docs/NEWSLETTER.md');
    for (const f of ['newsletter_state', 'newsletter_subscribe', 'newsletter_unsubscribe']) {
      for (const [name, src] of [['migration', sql], ['faux serveur', fake], ['app', app], ['contrat', doc]]) {
        assert.ok(src.includes(f), `${f} absent : ${name}`);
      }
      assert.ok(sql.includes(`grant execute on function public.${f}(`) && /to authenticated;/.test(sql), `${f} : GRANT authenticated`);
    }
    for (const f of ['newsletter_recipients', 'newsletter_unsubscribe_token']) {
      assert.ok(new RegExp(`grant execute on function public\\.${f}\\([^)]*\\) to service_role;`).test(sql), `${f} : serveur seulement`);
      assert.ok(doc.includes(f), `${f} absent du contrat`);
    }
    for (const [name, src] of [['migration', sql], ['faux serveur', fake], ['app', app], ['contrat', doc]]) {
      assert.ok(src.includes('no_email') && src.includes('has_email'), `compte sans adresse (no_email, has_email) absent : ${name}`);
    }
    assert.ok(!/to anon/.test(sql), 'rien pour anon');
    assert.ok(fs.existsSync(path.join(ROOT, 'supabase/rollback/20261031230000_newsletter_down.sql')), 'retour arrière');
  });

  test('pages juridiques : une seule liste d\'adresses, toutes sur mdlf.app et existantes', () => {
    const urls = JSON.parse(run('JSON.stringify(LEGAL_URLS)'));
    for (const [k, u] of Object.entries(urls)) {
      const m = u.match(/^https:\/\/mdlf\.app\/([a-z-]+\.html)(?:#([\w-]+))?$/);
      assert.ok(m, `${k} : ${u}`);
      assert.ok(PAGES.includes(m[1]), `${k} : page inconnue ${m[1]}`);
      if (m[2]) assert.ok(read(m[1]).includes(`id="${m[2]}"`), `${k} : ancre #${m[2]} absente de ${m[1]}`);
    }
    // Plus d'adresse de page juridique écrite en dur ailleurs que dans legal-links.js
    for (const f of ['js/features/settings.js', 'js/features/paywall-ui.js', 'js/features/newsletter-ui.js']) {
      assert.ok(!/https:\/\/mdlf\.app\/(privacy|cgu|cgv|mentions)/.test(read(f)), `${f} : adresse en dur`);
    }
  });

  test('pages juridiques : statiques (aucun script, CSP du site), FR puis EN, liens internes valides', () => {
    for (const f of PAGES) {
      const html = read(f);
      assert.ok(!/<script/i.test(html), `${f} : script (refusé par la CSP de mdlf.app)`);
      assert.ok(html.includes('<html lang="fr">') && html.includes('href="legal.css"'), `${f} : langue ou feuille de style`);
      assert.ok(/<title>[^<]+· MDLF Training<\/title>/.test(html), `${f} : titre`);
      assert.ok(/lang="en"/.test(html) || f === 'privacy.html', `${f} : version anglaise`);
      for (const [, page, anchor] of html.matchAll(/href="([a-z-]+\.html)?(?:#([\w-]+))?"/g)) {
        const target = page || f;
        assert.ok(PAGES.includes(target), `${f} : lien vers ${target} inexistant`);
        if (anchor) assert.ok(read(target).includes(`id="${anchor}"`), `${f} : ancre ${target}#${anchor} absente`);
      }
    }
    assert.ok(read('.github/workflows/tests.yml').includes('cp privacy.html mentions-legales.html cgu.html cgv.html suppression-compte.html legal.css web-public/'),
      'pages publiées par la CI');
  });

  test('pages juridiques : chaque emplacement à compléter est listé dans docs/JURIDIQUE.md', () => {
    const doc = read('docs/JURIDIQUE.md');
    const todos = new Set();
    for (const f of PAGES) for (const [, t] of read(f).matchAll(/<span class="a-completer">\[([^\]]+)\]<\/span>/g)) todos.add(t);
    for (const t of todos) assert.ok(doc.includes(t), `emplacement non listé : ${t}`);
    // 1.0 sans paiement (02/12/2026) : tout est rempli, SIRET et code APE publiés, médiateur annoncé avant l'ouverture des abonnements
    assert.equal(todos.size, 0, 'aucun emplacement restant');
    const ml = read('mentions-legales.html'), cgv = read('cgv.html'), cgu = read('cgu.html');
    assert.ok(ml.includes('104 499 660 00025') && ml.includes('6201Z') && !/RCS/.test(ml), 'SIRET et APE, sans numéro RCS');
    assert.ok(cgv.includes('pas encore en vigueur') && cgv.includes('not yet in force') && !/en vigueur le \d/.test(cgv), 'CGV pas encore en vigueur, sans date');
    assert.ok(cgu.includes('en vigueur le 2 décembre 2026') && cgu.includes('in force from December 2, 2026'), 'CGU datées');
    for (const [p, t] of [[ml, 'sera désigné avant leur ouverture'], [cgu, 'il le sera avant leur ouverture'], [cgv, 'Il le sera avant leur ouverture']]) assert.ok(p.includes(t), `médiateur annoncé : ${t}`);
    assert.ok(doc.includes('adhérer à la CM2C (48 € pour 3 ans)'), 'note de l\'ouverture des abonnements');
  });

  test('pages juridiques : la publication refuse toute page avec un emplacement à compléter', async () => {
    const { legalPlaceholders } = await import(path.join(ROOT, 'scripts/check-legal-pages.mjs'));
    sameJSON(legalPlaceholders('<p>SIRET : 123</p>\n<p>Médiateur : CM2C</p>'), [], 'page remplie');
    for (const bad of ['<span class="a-completer">[x]</span>', '<span class="note a-completer">x</span>', '[À COMPLÉTER : date]',
      '[À VÉRIFIER : RCS]', '[TO COMPLETE: phone]', '[TO CHECK: RCS]']) {
      assert.equal(legalPlaceholders(`<p>ok</p>\n<p>${bad}</p>`).length, 1, bad);
      assert.equal(legalPlaceholders(`<p>${bad}</p>`)[0].line, 1, `${bad} : ligne`);
    }
    // Le job deploy lance la garde AVANT la copie, sur exactement les pages copiées
    const ci = read('.github/workflows/tests.yml');
    const guard = ci.indexOf('node scripts/check-legal-pages.mjs privacy.html mentions-legales.html cgu.html cgv.html suppression-compte.html');
    const copy = ci.indexOf('cp privacy.html mentions-legales.html cgu.html cgv.html suppression-compte.html legal.css web-public/');
    assert.ok(guard > ci.indexOf('  deploy:') && guard < copy, 'garde des emplacements avant la publication');
  });

  test('mise à jour à chaud : refusée si une page juridique de l\'app est absente en ligne', async () => {
    const { legalUrlsFromSource, pagesToCheck, checkLegalOnline } = await import(path.join(ROOT, 'scripts/check-legal-online.mjs'));
    const urls = legalUrlsFromSource(read('js/data/legal-links.js'));
    assert.ok(urls.length >= 6 && urls.every(u => u.startsWith('https://mdlf.app/')), 'adresses lues dans legal-links.js');
    const pages = pagesToCheck(urls);
    assert.equal(pages.length, 4, 'chaque page téléchargée une seule fois');
    // Ancres françaises puis anglaises (app en anglais : LEGAL_URLS_EN)
    sameJSON(pages.find(p => p.url.endsWith('/cgv.html')).anchors, ['remboursement', 'en', 'remboursement-en']);
    sameJSON(pages.find(p => p.url.endsWith('/privacy.html')).anchors,
      ['newsletter', 'nutrition', 'partage-coach', 'en', 'newsletter-en', 'nutrition-en', 'partage-coach-en']);
    // Chaque page servie en ligne = la page du dépôt ; aucun réseau
    const local = Object.fromEntries(PAGES.map(f => [`https://mdlf.app/${f}`, read(f)]));   // l'app n'ouvre pas suppression-compte.html : 4 pages vérifiées
    const fakeFetch = (overrides = {}) => async url => {
      if (url in overrides) { const o = overrides[url]; if (o instanceof Error) throw o; return o; }
      return url in local ? { ok: true, status: 200, text: async () => local[url] } : { ok: false, status: 404, text: async () => '' };
    };
    const opts = f => ({ fetchImpl: f, waitMs: 0 });
    sameJSON(await checkLegalOnline(urls, opts(fakeFetch())), [], 'pages du dépôt en ligne : publication permise');
    sameJSON(await checkLegalOnline(urls, opts(fakeFetch({ 'https://mdlf.app/cgu.html': { ok: false, status: 404, text: async () => '' } }))),
      ['https://mdlf.app/cgu.html : HTTP 404'], 'CGU absentes (état du 31/10) : refus');
    assert.equal((await checkLegalOnline(urls, opts(fakeFetch({ 'https://mdlf.app/cgv.html': new Error('réseau') })))).length, 1, 'injoignable : refus');
    sameJSON(await checkLegalOnline(urls, opts(fakeFetch({ 'https://mdlf.app/privacy.html': { ok: true, status: 200, text: async () => '<h2 id="mentions">x</h2>' } }))),
      ['https://mdlf.app/privacy.html#newsletter : ancre absente de la page en ligne', 'https://mdlf.app/privacy.html#nutrition : ancre absente de la page en ligne',
        'https://mdlf.app/privacy.html#partage-coach : ancre absente de la page en ligne',
        ...['en', 'newsletter-en', 'nutrition-en', 'partage-coach-en'].map(a => `https://mdlf.app/privacy.html#${a} : ancre absente de la page en ligne`)],
      'ancienne politique sans #newsletter ni #nutrition : refus');
    let calls = 0;
    const flaky = async url => (++calls === 1 ? { ok: false, status: 503, text: async () => '' } : fakeFetch()(url));
    sameJSON(await checkLegalOnline(urls, opts(flaky)), [], 'erreur passagère : réessayée');
    assert.throws(() => pagesToCheck(['http://mdlf.app/cgu.html']), /https/);
    // ota.yml lance les deux gardes AVANT de construire et publier le paquet
    const ota = read('.github/workflows/ota.yml');
    const build = ota.indexOf('python3 scripts/ota-bundle.py');
    for (const cmd of ['node scripts/check-legal-pages.mjs privacy.html mentions-legales.html cgu.html cgv.html', 'node scripts/check-legal-online.mjs']) {
      const at = ota.indexOf(cmd);
      assert.ok(at > 0 && at < build, `ota.yml : « ${cmd} » avant la publication`);
    }
    // Envoi TestFlight : mêmes gardes, avant la signature (mode testflight seulement)
    const ios = read('.github/workflows/ios.yml');
    const sign = ios.indexOf('- name: Certificat et profil de distribution');
    const step = ios.slice(ios.indexOf('- name: Pages juridiques complètes et en ligne'), sign);
    assert.ok(sign > 0 && step.includes('if: ${{ inputs.testflight }}'), 'ios.yml : garde en mode testflight, avant la signature');
    for (const cmd of ['node scripts/check-legal-pages.mjs privacy.html mentions-legales.html cgu.html cgv.html', 'node scripts/check-legal-online.mjs']) {
      assert.ok(step.includes(cmd), `ios.yml : « ${cmd} »`);
    }
  });

  test('conditions de vente : prix France identiques au contrat (docs/PAYANT_V1.md), élèves de coach sans rien à payer', () => {
    const cgv = read('cgv.html'), contract = read('docs/PAYANT_V1.md');
    const rows = [...contract.matchAll(/^\| [^|]+ \| `com\.mdlf\.training\.(\w+)\.(monthly|yearly)` \| \d+ \| \d+ \| ([\d,]+) € \|/gm)];
    assert.equal(rows.length, 10, 'dix produits dans le contrat');
    for (const [, tier, period, price] of rows) assert.ok(cgv.includes(`${price} €`), `${tier} ${period} : ${price} € absent des CGV`);
    // Décision du 16/11/2026 : l'élève d'un coach ne paie rien (plus d'offre à 4,89 €), 7 jours de grâce
    assert.ok(cgv.includes('<strong>ne paie rien</strong>') && cgv.includes('<strong>7 jours</strong>') && cgv.includes('pay nothing'), 'élève offert, FR et EN');
    assert.ok(!/4,89|€4\.89|Offre élève|Student offer|25 %/.test(cgv), 'CGV : ancienne offre élève');
    assert.ok(!/4,89|25 % de moins|25% off|remise élève|student discount/.test(read('privacy.html')), 'confidentialité : ancienne offre élève');
    for (const s of ['3 mois gratuits', '2 mois gratuits', 'au moins 24 heures avant la fin de l\'essai', 'reportaproblem.apple.com', 'TVA non applicable, art. 293 B du CGI']) {
      assert.ok(cgv.includes(s), `CGV : « ${s} » absent`);
    }
  });

  test('page de suppression du compte (exigée par Google Play) : app nommée, chemin dans l\'app, demande par e-mail, ce qui reste, FR et EN', () => {
    const page = read('suppression-compte.html'), cut = page.indexOf('<hr>'), fr = page.slice(0, cut), en = page.slice(cut);
    assert.ok(fr.includes('MDLF Training') && fr.includes('Maxence de La Fouchardière'), 'app et éditeur nommés (règle de Google)');
    // Chemin réel dans l'app : Réglages › Compte › « Supprimer mon compte »
    assert.ok(fr.includes('Réglages › Compte') && fr.includes('Supprimer mon compte') && en.includes('Réglages › Compte'), 'chemin dans l\'app');
    assert.ok(read('js/features/account-ui.js').includes("t('account.deleteAccount')") && read('js/core/lang/fr/compte.js').includes('\'account.deleteAccount\': \'Supprimer mon compte\''), 'bouton toujours dans l\'app');
    // Demande sans l'app : e-mail de contact (aucun formulaire : la page reste sans script, CSP du site)
    assert.ok(/href="mailto:contact@mdlf\.app\?subject=Suppression%20de%20mon%20compte%20MDLF%20Training"/.test(fr), 'FR : demande par e-mail');
    assert.ok(/href="mailto:contact@mdlf\.app\?subject=Delete%20my%20MDLF%20Training%20account"/.test(en), 'EN : demande par e-mail');
    // Ce qui reste et combien de temps : mêmes 90 jours que la sauvegarde de la base et que la confidentialité
    const days = Number(read('.github/workflows/sauvegarde-base.yml').match(/retention-days:\s*(\d+)/)[1]);
    assert.ok(fr.includes(`<strong>${days} jours</strong>`) && en.includes(`<strong>${days} days</strong>`), 'conservation des sauvegardes');
    assert.ok(fr.includes('privacy.html#sauvegardes') && en.includes('privacy.html#sauvegardes-en'), 'renvoi à la confidentialité');
    // Abonnement : résilier d'abord, dans la boutique
    assert.ok(/n'arrête pas un abonnement/.test(fr) && /does not stop a subscription/.test(en), 'abonnement à résilier à part');
    assert.ok(fr.includes('id="sans-l-app"') && en.includes('id="sans-l-app-en"'), 'ancres dédiées');
    // Liée depuis la confidentialité (FR et EN) et publiée sur mdlf.app avec les autres pages
    const privacy = read('privacy.html'), pcut = privacy.indexOf('<hr>');
    assert.ok(privacy.slice(0, pcut).includes('href="suppression-compte.html"') && privacy.slice(pcut).includes('href="suppression-compte.html#en"'), 'lien depuis privacy.html');
    assert.match(read('scripts/build-web-public.mjs'), /'suppression-compte\.html'/, 'copiée dans dist-web/');
  });

  // Note d'examen (docs/REVUE_APPLE.md, section 2) : sous la limite de 4000 caractères d'App Store Connect, une fois les
  // crochets remplacés (40 caractères comptés pour chaque valeur), et chaque fonction de la build y garde son paragraphe
  test('note d\'examen : moins de 4000 caractères, un paragraphe par fonction de la build', () => {
    const md = read('docs/REVUE_APPLE.md');
    const sec = md.slice(md.indexOf('\n## 2.'), md.indexOf('\n## 3.'));
    const note = sec.split('\n').filter(l => l.startsWith('>')).map(l => l.replace(/^> ?/, '')).join('\n');
    const filled = note.replace(/\[[^\]\n]*\]/g, 'x'.repeat(40));
    assert.equal((note.match(/\[[A-ZÉÈ ]+\]/g) || []).length, 3, 'adresse, mot de passe et numéro à remplacer');
    assert.ok([...filled].length <= 4000, `note de ${[...filled].length} caractères une fois remplie (4000 au plus dans ASC)`);
    for (const k of ['Subscriptions (3.1.2)', 'Account (5.1.1(v))', 'Demo account', 'Coach plans', 'Codes:', 'Photos de bilan', 'Check-in video and voice', 'Program import', 'AI help (5.1.2(i))', 'several photos', 'Shopping list', 'Nouveau programme pour', 'Video calls', '"audio" background mode', 'Contact:'])
      assert.ok(note.includes(k), `paragraphe « ${k} » présent`);
  });

  // Vague 4 de l'anglais (docs/ANGLAIS.md) : chaque page a sa traduction anglaise complète dans la même page
  test('pages juridiques : version anglaise complète, mêmes sections, ancres, chiffres, e-mails et liens que le français', () => {
    for (const f of PAGES) {
      const html = read(f), cut = html.indexOf('<hr>'), en = html.slice(cut);
      assert.ok(cut > 0 && /<h1 id="en" lang="en">[^<]+<\/h1>\s*<div lang="en">/.test(en) && en.trimEnd().endsWith('</div>\n</main>\n</body>\n</html>'),
        `${f} : partie anglaise (#en, div lang="en") après le français`);
      assert.ok(en.includes('The French version above is the authoritative version and prevails in case of discrepancy.'), `${f} : le français fait foi`);
      assert.ok(html.slice(0, cut).includes('href="#en" lang="en">English</a>'), `${f} : lien « English » dans l'en-tête français`);
      sameJSON(legalParity(html), [], `${f} : écarts entre le français et l'anglais`);
      assert.ok(legalSections(en).length >= 4, `${f} : sections anglaises`);
    }
    // Garde elle-même testée : un chiffre, une section, une ancre ou un lien qui diverge est vu
    const page = (frBody, enBody) => `<section><h2 id="a">A</h2>${frBody}</section><hr><h1 id="en" lang="en">E</h1><div lang="en"><section><h2 id="a-en">A</h2>${enBody}</section></div>`;
    sameJSON(legalParity(page('<p>4,99 € · 1 032,5 kg · SIRET 104 499 660 00025 · 2 décembre 2026</p>', '<p>€4.99 · 1,032.5 kg · SIRET 104 499 660 00025 · December 2, 2026</p>')), [], 'formats FR et EN équivalents');
    assert.equal(legalParity(page('<p>90 jours</p>', '<p>30 days</p>')).length, 1, 'durée changée');
    assert.equal(legalParity(page('<p>x</p>', '<p>x</p><p>y</p>')).length, 1, 'paragraphe en trop');
    assert.equal(legalParity(page('<p><a href="cgv.html#prix">x</a></p>', '<p><a href="cgv.html">x</a></p>')).length, 1, 'lien interne sans son ancre anglaise');
    assert.equal(legalParity(page('<p>a@mdlf.app</p>', '<p>b@mdlf.app</p>')).length, 1, 'e-mail changé');
    assert.equal(legalParity(page('<p>x</p></section><section><p>y</p>', '<p>x</p>')).length, 1, 'section manquante');
  });

  test('pages juridiques : app en anglais, chaque adresse ouvre la traduction anglaise (#en, #X-en)', () => {
    const fr = JSON.parse(run('JSON.stringify(LEGAL_URLS_FR)')), en = JSON.parse(run('JSON.stringify(LEGAL_URLS_EN)'));
    sameJSON(Object.keys(en), Object.keys(fr), 'mêmes clés');
    assert.equal(en.privacy, 'https://mdlf.app/privacy.html#en');
    assert.equal(en.refund, 'https://mdlf.app/cgv.html#remboursement-en');
    for (const [k, u] of Object.entries(en)) {
      const [, page, anchor] = u.match(/^https:\/\/mdlf\.app\/([a-z-]+\.html)#([\w-]+)$/);
      assert.ok(anchor === 'en' || anchor.endsWith('-en'), `${k} : ancre anglaise`);
      assert.ok(read(page).slice(read(page).indexOf('<hr>')).includes(`id="${anchor}"`), `${k} : #${anchor} absente de la partie anglaise de ${page}`);
    }
    // LEGAL_URLS suit la langue de l'app (français dans le contexte des tests)
    sameJSON(JSON.parse(run('JSON.stringify(LEGAL_URLS)')), fr, 'français par défaut');
    const src = read('js/data/legal-links.js');
    assert.ok(/const LEGAL_URLS = typeof LANG !== 'undefined' && LANG === 'en' \? LEGAL_URLS_EN : LEGAL_URLS_FR;/.test(src), 'choix par LANG');
    assert.ok(read('index.html').indexOf('js/core/i18n.js') < read('index.html').indexOf('js/data/legal-links.js'), 'i18n.js chargé avant legal-links.js');
  });
}
