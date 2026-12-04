// ═══════════════════════════════════════════════════════════
//  MDLF Coach sur ordinateur : éditeur des plans diète, ce qui s'ajoute aux repas et aux aliments (audit coach du
//  04/12/2026, docs/COACH_WEB.md « Plans diète ») :
//  - Compléments du plan (nom, dose, moment ; noms courants proposés) ;
//  - « Au choix » : 1 à 3 aliments que l'élève peut prendre à la place, quantité à kcal égales ;
//  - heure du repas (facultative) ;
//  - objectifs en g par kg (poids de l'élève pris de ses pesées partagées) ;
//  - « Coller une liste » : repas tapés ou copiés d'Excel, vérifiés avant l'ajout.
//  Logique : js/data/diet-extras.js et js/desk/diet-edit-model.js ; gestes branchés par js/desk/diet-editor.js.
// ═══════════════════════════════════════════════════════════
'use strict';

// ── Gabarits ────────────────────────────────────────────────

function deskDtSuppsHtml(plan) {
  const list = plan.supps || [];
  const fld = (s, k, label, ph, max, listId = '') => `<input class="in" data-dt-f="supp" data-k="${k}" data-supp="${esc(s.id)}" maxlength="${max}" autocomplete="off"${listId ? ` list="${listId}"` : ''} value="${esc(s[k] || '')}" placeholder="${esc(ph)}" aria-label="${esc(`${label} de ${s.name}`)}">`;
  const rows = list.map(s => `<li class="dt-supp">${fld(s, 'name', 'Nom', 'Nom', DIET_SUPP_NAME_MAX, 'dt-supp-names')}${fld(s, 'dose', 'Dose', 'Dose, par ex. 5 g', DIET_SUPP_TEXT_MAX)}${fld(s, 'when', 'Moment', 'Moment', DIET_SUPP_TEXT_MAX, 'dt-supp-when')}
      <button type="button" class="btn link danger ic" data-dt="supp-rm" data-supp="${esc(s.id)}" aria-label="${esc(`Retirer ${s.name}`)}">${deskIcon('trash', 'sm')}</button></li>`).join('');
  return `<section class="gblock" aria-labelledby="h-dt-supp"><h3 class="gh" id="h-dt-supp">Compléments</h3>
    ${list.length ? `<ul class="group dt-supps" aria-labelledby="h-dt-supp">${rows}</ul>` : ''}
    ${list.length < DIET_SUPP_MAX ? `<form class="pg-add dt-addsupp" data-dt-form="supp"><label class="sr" for="dt-newsupp">Nom du complément</label>
      <input id="dt-newsupp" class="in wide" list="dt-supp-names" maxlength="${DIET_SUPP_NAME_MAX}" autocomplete="off" placeholder="Créatine, magnésium, vitamine D…">
      <button class="btn link">${deskIcon('plus', 'sm')}Ajouter</button></form>` : ''}
    <datalist id="dt-supp-names">${DIET_SUPP_NAMES.map(n => `<option value="${esc(n)}"></option>`).join('')}</datalist>
    <datalist id="dt-supp-when">${DIET_SUPP_WHEN.map(n => `<option value="${esc(n)}"></option>`).join('')}</datalist>
    <div class="gfoot">Sans calories, pour tous les jours du plan : l'élève les voit sous ses repas.</div></section>`;
}

// Poids de l'élève de l'onglet (dernière pesée partagée), sinon rien
function deskDtStudentKg() {
  const sid = dt.ctx?.kind === 'student' ? dt.ctx.sid : null, s = view.student;
  const w = sid && s?.id === sid && s.weights?.shared ? s.weights.weights[0] : null;
  return w ? w.kg : null;
}
// Objectifs en g/kg : poids, protéines, glucides, lipides → grammes et kcal (bouton « Calculer en g/kg »)
function deskDtPerKgHtml() {
  if (!dt.perKg) return '<button type="button" class="btn link" data-dt="pkg" aria-expanded="false" aria-controls="dt-pkg">Calculer en g/kg</button>';
  const kg = deskDtStudentKg(), v = dt.perKgVals || {};
  const f = (k, label, unit, val) => `<label class="dt-tf"><span>${esc(label)}</span><input class="in w" id="dt-pk-${k}" inputmode="decimal" autocomplete="off" value="${esc(val ?? '')}"><span class="muted">${unit}</span></label>`;
  return `<form class="dt-pkg" id="dt-pkg" data-dt-form="pkg" aria-label="Objectifs en grammes par kilo">
    <div class="group dt-tg">${f('kg', 'Poids de l\'élève', 'kg', v.kg ?? (kg ? fmtNum(kg, 1) : ''))}${f('p', 'Protéines', 'g/kg', v.p ?? '2')}${f('c', 'Glucides', 'g/kg', v.c ?? '4')}${f('f', 'Lipides', 'g/kg', v.f ?? '1')}</div>
    <p class="err" id="dt-pk-err" role="alert">${esc(dt.perKgErr || '')}</p>
    <div class="gfoot">${esc(kg ? 'Poids : sa dernière pesée partagée.' : 'Poids à taper : l\'élève ne partage pas ses pesées.')} Les calories viennent des trois macros (4, 4 et 9 kcal par gramme).</div>
    <div class="ck-acts"><button type="button" class="btn" data-dt="pkg">Fermer</button><button class="btn tint">Appliquer</button></div></form>`;
}

// Ligne « Au choix » sous un aliment : chaque remplacement, et le retirer
function deskDtAltsHtml(m, it) {
  if (!it.alts?.length) return '';
  const name = foodName(it.name);
  return `<div class="dt-alts"><span class="muted">Au choix :</span>${it.alts.map((a, i) => `<span class="dt-alt"><span class="num">${esc(`${foodName(a.name)} ${a.g} g`)}</span><button type="button" class="btn link ic" data-dt="alt-rm" data-meal="${esc(m.id)}" data-item="${esc(it.id)}" data-i="${i}" aria-label="${esc(`Retirer ${foodName(a.name)} des choix pour ${name}`)}">${deskIcon('close', 'xs')}</button></span>`).join('')}</div>`;
}
const deskDtTimeHtml = m => (m.time ? `<span class="dt-time num">${esc(dietTimeText(m.time))}</span>` : '');

// ── Champs et gestes (appelés par js/desk/diet-editor.js) ───

// Champ propre à ce fichier : true s'il est traité
function deskDtMoreField(t, commit) {
  const f = t.dataset.dtF;
  if (f === 'mealtime') {
    if (!commit) return true;
    const mealId = t.dataset.meal;
    deskDtChange(() => deskDtSetMealTime(deskDtDayObj(), mealId, t.value), { say: t.value ? `Heure : ${dietTimeText(cleanDietTime(t.value))}` : 'Sans heure' });
    return true;
  }
  if (f === 'supp') {
    if (!commit) return true;
    const ok = deskDtChange(p => deskDtSetSupp(p, t.dataset.supp, t.dataset.k, t.value), { render: false });
    if (ok === false && t.dataset.k === 'name') { t.value = dt.draft.supps?.find(x => x.id === t.dataset.supp)?.name || ''; deskToast('Nom vide ou déjà dans la liste.'); }
    return true;
  }
  return false;
}
// Geste (data-dt) propre à ce fichier : true s'il est traité
function deskDtMoreClick(a, el) {
  const mealId = el.dataset.meal, itemId = el.dataset.item;
  if (a === 'supp-rm') {
    const s = dt.draft.supps?.find(x => x.id === el.dataset.supp);
    deskDtChange(p => deskDtRemoveSupp(p, el.dataset.supp), { say: s ? `Retiré : ${s.name}. Ctrl + Z pour annuler` : '' });
    return true;
  }
  if (a === 'pkg') {
    dt.perKg = !dt.perKg; dt.perKgErr = '';
    deskRender();
    (dt.perKg ? document.getElementById('dt-pk-kg') : document.querySelector('[data-dt="pkg"]'))?.focus();
    return true;
  }
  if (a === 'alt-rm') {
    const it = deskDtItem(deskDtDayObj(), mealId, itemId), alt = it?.alts?.[Number(el.dataset.i)];
    deskDtChange(() => deskDtRemoveAlt(deskDtDayObj(), mealId, itemId, Number(el.dataset.i)), { say: alt ? `${foodName(alt.name)} retiré des choix` : '' });
    document.getElementById(`dt-alt-${dtIdPart(mealId)}-${dtIdPart(itemId)}`)?.focus();
    return true;
  }
  if (a === 'alts') { deskDtPick(mealId, { altFor: itemId }); return true; }
  if (a === 'paste') { deskDtPasteDialog(mealId); return true; }
  return false;
}
// Entrée dans le champ du nouveau complément : la liste de noms proposés (datalist) ne doit pas l'avaler (WebKit)
document.addEventListener('keydown', e => {
  if (e.key !== 'Enter' || e.target.id !== 'dt-newsupp' || e.isComposing) return;
  e.preventDefault();
  e.target.form?.requestSubmit();
});
document.addEventListener('submit', e => {
  const f = e.target.closest('form[data-dt-form="supp"], form[data-dt-form="pkg"]');
  if (!f || !dt.draft) return;
  e.preventDefault();
  if (f.dataset.dtForm === 'supp') {
    const input = document.getElementById('dt-newsupp'), name = input?.value.trim() || '';
    if (!name) { input?.focus(); return; }
    const r = deskDtChange(p => deskDtAddSupp(p, name), { say: `Complément ajouté : ${name}` });
    if (r?.kind) { deskToast(DESK_DT_ERRORS[r.kind]); return; }
    // Suite logique : la dose du complément ajouté
    if (r?.id) document.querySelector(`[data-dt-f="supp"][data-k="dose"][data-supp="${r.id}"]`)?.focus();
    return;
  }
  const read = k => document.getElementById(`dt-pk-${k}`)?.value ?? '';
  const v = { kg: read('kg'), p: read('p'), c: read('c'), f: read('f') };
  dt.perKgVals = v;
  const r = dietPerKgTargets(v);
  document.querySelectorAll('.dt-pkg [aria-invalid]').forEach(x => x.removeAttribute('aria-invalid'));
  if (r.err) {
    dt.perKgErr = r.err;
    const err = document.getElementById('dt-pk-err');
    if (err) err.textContent = r.err;
    document.getElementById(`dt-pk-${r.field}`)?.setAttribute('aria-invalid', 'true');
    return;
  }
  dt.perKgErr = ''; dt.perKg = false;
  const t = r.targets;
  // Champ du formulaire quitté avant le rendu (un champ qui garde le focus diffère le rendu de l'éditeur)
  document.activeElement?.blur?.();
  deskDtChange(() => { const o = deskDtDayObj(), nt2 = cleanDietTargets({ ...(o.targets || {}), ...t }); if (nt2) o.targets = nt2; },
    { say: `Objectifs : ${[t.kcal ? `${t.kcal} kilocalories` : '', t.p != null ? `${t.p} grammes de protéines` : '', t.c != null ? `${t.c} de glucides` : '', t.f != null ? `${t.f} de lipides` : ''].filter(Boolean).join(', ')}`, render: false });
  deskRender();
  document.querySelector('[data-dt="pkg"]')?.focus();
});

// ── Coller une liste ────────────────────────────────────────

// Repas tapés ou copiés (Excel, Google Sheets, notes) : chaque ligne lue en direct, aliment trouvé dans la table Ciqual
// et Mes aliments ; une ligne douteuse se corrige dans sa liste (ou s'ignore) avant « Ajouter »
function deskDtPasteDialog(mealId, text = '') {
  const meal = deskDtMeal(deskDtDayObj(), mealId);
  if (!meal) return;
  deskDtFoods();
  const dlg = deskDtDialog('dt-dlg dt-paste', `Coller une liste dans ${meal.name}`);
  const st = { text, rows: [] };
  const own = () => dt.acc?.dietFoods || [];
  const read = () => { st.rows = foodDb || own().length ? dietResolvePaste(dietParsePaste(st.text), { own: own() }) : []; };
  const items = () => st.rows.filter(r => !r.name);
  const ok = () => items().filter(r => r.food && !r.skip);
  const rowHtml = (r, i) => {
    if (r.name) return `<li class="row dt-ph"><b>${esc(r.name)}</b><span class="muted grow">repas</span></li>`;
    if (!r.food) return `<li class="row dt-pr bad"><span class="grow"><b>${esc(r.query)}</b><span class="t2 blk">Introuvable : ligne ignorée. Écris le nom autrement dans la liste.</span></span></li>`;
    const opts = [...r.cands.map((f, j) => [String(j), foodName(f.name)]), ['skip', 'Ignorer cette ligne']];
    const cur = r.skip ? 'skip' : String(Math.max(0, r.cands.indexOf(r.food)));
    return `<li class="row dt-pr${r.sure ? '' : ' warn'}"><span class="num dt-pq">${esc(r.por ? portionText(r.por.n, r.por) : `${r.g} g`)}</span>
      <span class="grow">${deskCkSelectHtml(`dtl-${i}`, `Aliment pour « ${r.query} »`, opts, cur, `data-pi="${i}"`)}${r.sure ? '' : '<span class="t2 blk">À vérifier</span>'}</span></li>`;
  };
  const listHtml = () => {
    if (!st.text.trim()) return '<p class="dlg-p">Une ligne par aliment : « 60 g flocons d\'avoine », « 2 œufs », « riz 150 g ». Des colonnes copiées d\'Excel marchent aussi. Une ligne « Déjeuner : » range la suite dans ce repas.</p>';
    if (dt.foods !== 'ready' && !own().length) return '<p class="dlg-p">Chargement de la table Ciqual…</p>';
    return `<ul class="group dt-list" aria-label="Lignes lues">${st.rows.map(rowHtml).join('')}</ul>`;
  };
  const foot = () => { const n = ok().length; return `<div class="dlg-f"><button type="button" class="btn" data-pc="no">Annuler</button><span class="grow"></span><button type="button" class="btn fill" data-pc="yes" ${n ? '' : 'disabled'}>${esc(n ? `Ajouter ${plural(n, 'aliment', 'aliments')}` : 'Ajouter')}</button></div>`; };
  const paintList = () => {
    dlg.querySelector('#dtl-res').innerHTML = listHtml();
    dlg.querySelector('#dtl-foot').innerHTML = foot();
    frTypoNode(dlg.querySelector('#dtl-res'));
  };
  dlg.innerHTML = `<h2 class="dlg-t">${esc(`Coller une liste dans ${meal.name}`)}</h2>
    <label class="sr" for="dtl-text">Liste des aliments</label>
    <textarea id="dtl-text" class="dt-ta" rows="6" maxlength="6000" placeholder="60 g flocons d'avoine&#10;1 banane&#10;250 ml lait demi-écrémé">${esc(text)}</textarea>
    <div id="dtl-res"></div><div id="dtl-foot"></div>`;
  frTypoNode(dlg);
  read(); paintList();
  let t0 = null;
  dlg.addEventListener('input', e => {
    if (e.target.id !== 'dtl-text') return;
    st.text = e.target.value;
    clearTimeout(t0);
    t0 = setTimeout(() => { read(); paintList(); }, 200);
  });
  dlg.addEventListener('change', e => {
    const i = e.target.dataset?.pi;
    if (i == null) return;
    const r = st.rows[Number(i)];
    if (e.target.value === 'skip') r.skip = true;
    else { r.skip = false; r.food = r.cands[Number(e.target.value)]; Object.assign(r, dietPasteQty(r, r.food)); r.sure = true; }
    paintList();
    dlg.querySelector(`[data-pi="${i}"]`)?.focus();
  });
  dlg.addEventListener('click', e => {
    const b = e.target.closest('[data-pc]');
    if (!b) return;
    if (b.dataset.pc === 'no') { dlg.close(); return; }
    clearTimeout(t0); read();
    const rows = st.rows;
    let res = null;
    deskDtChange(() => { res = deskDtApplyPaste(deskDtDayObj(), mealId, rows); }, { render: false });
    dlg.close();
    deskRender();
    if (res) deskToast([res.added ? `${plural(res.added, 'aliment ajouté', 'aliments ajoutés')}` : 'Rien d\'ajouté', res.skipped ? `${plural(res.skipped, 'ligne ignorée', 'lignes ignorées')}` : '', res.full ? `${res.full} hors place (25 aliments au plus par repas)` : ''].filter(Boolean).join(' · '));
  });
  dlg.showModal();
  if (dt.foods !== 'ready') deskDtLoadFoods().then(() => { if (dlg.isConnected) { read(); paintList(); } });
  dlg.querySelector('#dtl-text').focus();
}
