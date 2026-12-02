// Questions aux développeurs (supabase/functions/contact-dev/contact-policy.js) : validation de l'entrée, e-mail à
// l'équipe, cohérence avec les contraintes de public.dev_questions (migration 20261204010000_questions_dev.sql).
import fs from 'node:fs';
import path from 'node:path';

export default function ({ test, assert, sameJSON, ROOT }) {
  const load = () => import(path.join(ROOT, 'supabase/functions/contact-dev/contact-policy.js'));
  const base = { subject: 'question', message: 'Comment exporter mes séances ?' };
  const JPEG = '/9j/' + 'A'.repeat(96);   // fausse image : l'en-tête JPEG suffit à la validation

  test('contact-dev : entrée valide, nettoyée, clés inconnues jamais recopiées', async () => {
    const { validateContact } = await load();
    const r = validateContact({ ...base, message: '  Comment exporter mes séances ?  ', reply_email: ' Exemple@Test.fr ', app_version: '1.4 (212)', platform: 'ios',
      user_id: 'pirate', created_at: '2000-01-01', poids: 80 });
    sameJSON(r, { ok: true, value: { subject: 'question', message: 'Comment exporter mes séances ?', reply_email: 'exemple@test.fr', app_version: '1.4 (212)', platform: 'ios' }, screenshot: null });
    sameJSON(validateContact({ ...base, reply_email: '', app_version: '   ' }).value.reply_email, null);
    for (const subject of ['question', 'bug', 'idee', 'donnees', 'autre']) assert.equal(validateContact({ ...base, subject }).ok, true, subject);
    assert.equal(validateContact({ ...base, screenshot: JPEG }).screenshot, JPEG);
  });

  test('contact-dev : refus clairs (sujet, message trop court ou trop long, adresse, plateforme, capture)', async () => {
    const { validateContact, MESSAGE_MAX, CONTACT_SHOT_MAX } = await load();
    const bad = (b, field) => sameJSON({ ok: validateContact(b).ok, field: validateContact(b).field }, { ok: false, field }, JSON.stringify(b).slice(0, 60));
    bad(null, 'body'); bad([1], 'body');
    bad({ ...base, subject: 'pub' }, 'subject');
    bad({ ...base, message: 'court' }, 'message');
    bad({ ...base, message: 'x'.repeat(MESSAGE_MAX + 1) }, 'message');
    bad({ ...base, reply_email: 'pas-une-adresse' }, 'reply_email');
    bad({ ...base, platform: 'windows' }, 'platform');
    bad({ ...base, screenshot: 'iVBORw0KGgo=' }, 'screenshot');   // PNG : refusé, l'app envoie du JPEG
    bad({ ...base, screenshot: '/9j/<script>' }, 'screenshot');
    const big = validateContact({ ...base, screenshot: '/9j/' + 'A'.repeat(Math.ceil(CONTACT_SHOT_MAX * 4 / 3) + 8) });
    sameJSON({ ok: big.ok, error: big.error }, { ok: false, error: 'too_large' });
  });

  test('contact-dev : e-mail à l\'équipe, message dans le corps seulement, délai de 7 jours ouvrés', async () => {
    const { contactEmail } = await load();
    const m = contactEmail({ id: 7, user_id: 'u-1', subject: 'bug', message: '- Ligne 1\nLigne 2\u0007', reply_email: 'a@b.fr', app_version: '1.4', platform: 'ios', has_screenshot: true, created_at: '2026-12-02T10:00:00Z' });
    assert.equal(m.subject, 'Question : un problème (n° 7)');
    assert.equal(m.reply_to, 'a@b.fr');
    assert.ok(m.text.includes('Ligne 1\nLigne 2') && m.text.includes('7 jours ouvrés') && m.text.includes('Capture jointe : oui'));
    assert.ok(!m.text.split('\n').some(l => /^[-–—]/.test(l)), 'aucune ligne ne commence par un tiret');
    assert.ok(!m.subject.includes('Ligne'), 'le message n\'est jamais dans l\'objet');
    assert.equal(contactEmail({ id: 8, user_id: 'u', subject: 'autre', message: 'xxxxxxxxxx', reply_email: null, has_screenshot: false, created_at: 'x' }).reply_to, null);
  });

  test('contact-dev : mêmes bornes que la table et que la CGV (7 jours ouvrés)', async () => {
    const { CONTACT_SUBJECTS, MESSAGE_MIN, MESSAGE_MAX, QUESTIONS_PER_DAY, RESPONSE_DAYS, EMAIL_RE } = await load();
    const sql = fs.readFileSync(path.join(ROOT, 'supabase/migrations/20261204010000_questions_dev.sql'), 'utf8');
    assert.ok(sql.includes(`char_length(message) between ${MESSAGE_MIN} and ${MESSAGE_MAX}`), 'longueur du message');
    assert.ok(sql.includes(`subject in (${Object.keys(CONTACT_SUBJECTS).map(k => `'${k}'`).join(', ')})`), 'sujets');
    assert.ok(sql.includes(`>= ${QUESTIONS_PER_DAY} then`), 'limite par compte');
    assert.ok(fs.readFileSync(path.join(ROOT, 'cgv.html'), 'utf8').includes(`Réponse sous ${RESPONSE_DAYS} jours ouvrés`), 'délai des CGV');
    // L'app reprend les mêmes sujets et la même limite de longueur (js/data/contact-dev.js)
    const app = fs.readFileSync(path.join(ROOT, 'js/data/contact-dev.js'), 'utf8');
    for (const k of Object.keys(CONTACT_SUBJECTS)) assert.ok(app.includes(`'${k}'`), `sujet ${k} dans l'app`);
    assert.ok(app.includes(`CONTACT_MESSAGE_MAX = ${MESSAGE_MAX}`), 'longueur dans l\'app');
    // Adresse : le même motif dans l'app, la fonction serveur et la table
    assert.ok(app.includes(`CONTACT_EMAIL_RE = ${EMAIL_RE}`), 'motif de l\'adresse dans l\'app');
    assert.ok(sql.includes(`reply_email ~ '${EMAIL_RE.source}'`), 'motif de l\'adresse dans la table');
  });
}
