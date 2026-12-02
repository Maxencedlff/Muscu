// Coachs du 04/12 (docs/COACHS_V2.md) : vérification des coachs, annuaire et demande pour rejoindre, passage coach /
// pratiquant. Logique pure de l'app (js/data/coach-dir.js) et du site (coach-web/js/desk/verify.js), e-mails de la
// fonction coach-request-alert, et cohérence avec les trois migrations et features.json.
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

export default function ({ test, run, assert, sameJSON, ROOT }) {
  const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
  const MIG = {
    verif: 'supabase/migrations/20261204010000_verification_coachs.sql',
    annu: 'supabase/migrations/20261204020000_annuaire_coachs.sql',
    pass: 'supabase/migrations/20261204030000_passage_coach.sql',
  };

  test('annuaire : mêmes spécialités que le serveur, 4 au plus, inconnues écartées', () => {
    const keys = run('COACH_SPECIALTIES.map(s => s[0])');
    const sql = read(MIG.annu).match(/array\[([^\]]+)\]::text\[\] \$\$/)[1];
    sameJSON(keys, [...sql.matchAll(/'([a-z]+)'/g)].map(m => m[1]));
    sameJSON(run(`cleanSpecialties(['force', 'yoga', 'force', 'muscu', 'perte', 'masse', 'forme'])`), ['force', 'muscu', 'perte', 'masse']);
    sameJSON(run('cleanSpecialties(null)'), []);
    assert.equal(run(`specialtyLabel('debutant')`), 'Débutants');
    assert.equal(run(`specialtyLabel('<b>')`), null);
  });

  test('annuaire : fiche reçue nettoyée, jamais rien d\'autre que ce qui est prévu', () => {
    const c = run(`cleanDirCard({ user_id: 'u1', username: 'lucie.c', avatar: '🦁', city: 'Lyon', online: true, specialties: ['muscu', 'x'],
      badge: true, open: false, asked: false, students: 12, card_number: '04912ED0123' })`);
    sameJSON(c, { user_id: 'u1', username: 'lucie.c', avatar: '🦁', since: null, city: 'Lyon', online: true, specialties: ['muscu'], badge: true, open: false, asked: false });
    assert.equal(run(`cleanDirCard({ user_id: 'u1', username: null })`), null, 'sans pseudo : pas de fiche');
    assert.equal(run(`dirPlaceText({ city: 'Lyon', online: true })`), 'Lyon · En ligne');
    assert.equal(run(`dirPlaceText({ city: null, online: true })`), 'En ligne');
  });

  test('annuaire : ville saisie (invisibles retirés, espaces resserrées), places du coach', () => {
    assert.equal(run(`cleanCity('  Lyon\\u200B   7e ')`), 'Lyon 7e');
    assert.equal(run(`cleanCity('   ')`), null);
    assert.equal(run(`dirPlaces(cleanDirMe({ max_students: 5, tier_limit: 10 }))`), 5);
    assert.equal(run(`dirPlaces(cleanDirMe({ max_students: null, tier_limit: 10 }))`), 10);
    assert.equal(run(`dirPlaces(cleanDirMe({}))`), null);
    sameJSON(run(`cleanAskState({ pending: { user_id: 'c1', username: 'lucie.c', since: '2026-12-02' }, declined: 'x' })`),
      { pending: { user_id: 'c1', username: 'lucie.c', avatar: run('validAvatar(undefined)'), since: '2026-12-02' }, declined: [] });
  });

  test('annuaire : la saisie est vérifiée sur l\'appareil aux bornes du serveur', async () => {
    sameJSON(await run(`coachDirSave({ listed: true, city: '', online: false, specialties: [] })`), { ok: false, kind: 'place_required' });
    sameJSON(await run(`coachDirSave({ listed: true, city: 'L', online: false })`), { ok: false, kind: 'invalid_city' });
    sameJSON(await run(`coachDirSave({ listed: false, city: 'Lyon', specialties: ['muscu', 'force', 'masse', 'perte', 'forme'] })`), { ok: false, kind: 'invalid_specialty' });
    const sql = read(MIG.annu);
    assert.ok(/char_length\(c\) not between 2 and 60/.test(sql) && run('COACH_CITY_MAX') === 60, 'ville : 2 à 60 des deux côtés');
    assert.ok(/cardinality\(sp\) > 4/.test(sql) && run('COACH_SPECIALTY_MAX') === 4);
  });

  test('annuaire et passage : erreurs du serveur traduites, sans « coach » écrit en dur', () => {
    for (const k of ['age_required', 'declined', 'coach_full', 'place_required', 'invalid_city', 'invalid_specialty', 'invalid_limit']) {
      assert.equal(run(`coachDirErrorKind({ message: 'x ${k} y' })`), k);
      assert.ok(read(MIG.annu).includes(`'${k}'`), `${k} absente de la migration`);
      assert.ok(run(`coachDirErrorText('${k}')`).length > 10);
    }
    assert.equal(run(`coachDirErrorKind({ code: 'PGRST202', message: 'Could not find the function public.coach_directory_search' })`), 'missing');
  });

  test('passage : adieu de l\'ancien coach nettoyé', () => {
    sameJSON(run(`cleanFarewell({ name: 'lucie.c', at: '2026-12-02T10:00:00Z', cover_until: null })`), { name: 'lucie.c', at: Date.parse('2026-12-02T10:00:00Z'), cover_until: null });
    assert.equal(run('cleanFarewell(null)'), null);
    assert.equal(run('cleanFarewell({ name: 3 })'), null);
  });

  test('serveur : écritures par RPC seulement, rien d\'ouvert à anon, rien de public sur coach_at ni les achats', () => {
    for (const f of Object.values(MIG)) {
      const s = read(f);
      for (const m of s.matchAll(/create (?:or replace )?function (public\.\w+)\(([^)]*)\)/g)) {
        const sig = m[2].replace(/ default [^,]+/g, '').split(',').map(a => a.trim().split(/\s+/).pop()).filter(Boolean).join(', ');
        assert.ok(s.includes(`revoke all on function ${m[1]}(${sig})`), `${f} : ${m[1]}(${sig}) sans revoke`);
      }
      assert.ok(!/grant [^;]* to anon/.test(s), `${f} : droit donné à anon`);
      // Hors du schéma privé, aucune fonction ne lit coach_at, entitlement_claims ou app_config (tests/sql)
      for (const body of s.split(/create (?:or replace )?function /).filter(b => b.startsWith('public.'))) {
        assert.ok(!/coach_at|entitlement|app_config/.test(body.split('\n$$;')[0]), `${f} : ${body.slice(0, 40)}`);
      }
      assert.ok(fs.existsSync(path.join(ROOT, f.replace('migrations/', 'rollback/').replace('.sql', '_down.sql'))), `${f} : retour arrière`);
    }
    assert.ok(read(MIG.annu).includes("raise exception 'age_required'"), 'règle des 15 ans du Social');
  });

  test('vérification (site) : file nettoyée, lien de la fiche seulement vers le ministère, motif borné', () => {
    const html = read('coach-web/index.html');
    assert.ok(html.indexOf('js/desk/verify.js') > html.indexOf('js/desk/shell.js') && html.indexOf('js/desk/verify.js') < html.indexOf('js/desk/main.js'));
    const sandbox = { console, document: { addEventListener() {} }, deskRpc: null };
    const ctx = vm.createContext(sandbox);
    vm.runInContext(read('coach-web/js/desk/verify.js'), ctx);
    const r = code => vm.runInContext(code, ctx);
    const uid = '00000000-0000-4000-8000-00000000c0ac';
    const q = r(`vfCleanQueue({ pending: [{ user_id: '${uid}', username: 'lucie', card_name: 'Lucie M', card_number: '04912ED0123', diploma: 'BPJEPS',
      created_at: '2026-12-02T10:00:00Z', eaps_url: 'https://recherche-educateur.sports.gouv.fr/CartePro/04912ED0123' },
      { user_id: '${uid.replace('c0ac', 'c0ad')}', eaps_url: 'javascript:alert(1)' }, { user_id: 'pas-un-uuid' }],
      decided: [{ user_id: '${uid}', status: 'approved', mailed: true }, { user_id: '${uid}', status: 'revoked' }] })`);
    assert.equal(q.pending.length, 2);
    assert.equal(q.pending[0].eaps_url, 'https://recherche-educateur.sports.gouv.fr/CartePro/04912ED0123');
    assert.equal(q.pending[1].eaps_url, 'https://recherche-educateur.sports.gouv.fr', 'lien étranger remplacé par la page du ministère');
    assert.equal(q.decided.length, 1);
    assert.equal(r(`vfReasonOk('  Carte   expirée ')`), 'Carte expirée');
    assert.equal(r(`vfReasonOk('non')`), null);
    assert.equal(r(`vfReasonOk('x'.repeat(501))`), null);
    for (const t of r('VF_REASONS')) assert.ok(t.length >= 5 && t.length <= 500);
    // Les mêmes bornes que admin_coach_decide
    assert.ok(read(MIG.verif).includes('char_length(why) not between 5 and 500'));
  });

  test('e-mails : décision au coach (validée, refusée avec motif aplati), lien de l\'écran dans l\'alerte', async () => {
    const m = await import(path.join(ROOT, 'supabase/functions/coach-request-alert/alert-policy.js'));
    assert.equal(m.decisionTarget({ decision: '00000000-0000-4000-8000-00000000C0AC' }), '00000000-0000-4000-8000-00000000c0ac');
    assert.equal(m.decisionTarget({ decision: "x' or 1=1" }), null);
    assert.equal(m.decisionTarget(null), null);
    const ok = m.decisionEmail({ status: 'approved', username: 'lucie' });
    assert.ok(ok.subject.includes('vérifié') && ok.text.startsWith('Bonjour lucie,'));
    const no = m.decisionEmail({ status: 'rejected', reason: 'Carte\nSubject: pirate', username: 'paul' });
    assert.ok(no.text.includes('Motif : Carte Subject: pirate') && !no.subject.includes('Carte'));
    for (const l of [...ok.text.split('\n'), ...no.text.split('\n')]) assert.ok(!/^\s*[-–—]/.test(l), `ligne qui commence par un tiret : ${l}`);
    const alert = m.requestEmail({ user_id: 'u', card_name: 'a', card_number: 'b', diploma: 'c', created_at: 'd' }, 'x');
    assert.ok(alert.text.includes(m.ADMIN_SCREEN_URL) && m.ADMIN_SCREEN_URL === 'https://coach.mdlf.app/#/verification');
  });

  test('features.json : les nouveaux écrans et gestes sont déclarés (il faudra une build)', () => {
    const f = JSON.parse(read('features.json')).features;
    for (const id of ['coach.verification-admin', 'coach.verification-statut', 'coach.annuaire', 'coach.arreter',
      'ecran.coach-find', 'ecran.coach-card', 'ecran.coach-dir', 'ecran.coach-asks', 'ecran.coach-stop']) assert.ok(f.some(x => x.id === id), id);
    const last = JSON.parse(read('store/derniere-build.json')).features;
    assert.ok(!last.includes('coach.annuaire'), 'pas encore dans la dernière build examinée : OTA refusée, build nécessaire');
  });
}
