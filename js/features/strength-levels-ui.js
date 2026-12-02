// ═══════════════════════════════════════════════════════════
//  Niveau de force, écrans : Bibliothèque › Exercice, Progrès › Exercice, bilan, et choix des repères
//  (Réglages › Entraînement). Logique : js/data/strength-levels.js ; méthode et source : docs/ENTRAINEMENT.md
// ═══════════════════════════════════════════════════════════
'use strict';

const STRENGTH_SEX_LABELS = { male: t('strength.male'), female: t('strength.female'), none: t('strength.none') };

// Cinq segments, un par niveau : pleins jusqu'au niveau atteint, celui-ci rempli selon l'avance vers le suivant
function strengthScaleHtml(st) {
  const segs = STRENGTH_LEVELS.map((l, i) => {
    const fill = i < st.index ? 1 : i === st.index ? (st.next ? st.progress : 1) : 0;
    return `<span class="strength-scale__seg"><span class="strength-scale__fill" style="width:${Math.round(fill * 100)}%"></span></span>`;
  }).join('');
  const label = st.next ? t('strength.scaleSr', { level: st.label, pct: String(Math.round(st.progress * 100)), next: st.next.label }) : st.label;
  return `<div class="strength-scale" role="img" aria-label="${esc(label)}">${segs}</div>
    <div class="strength-scale__ends" aria-hidden="true"><span>${STRENGTH_LEVELS[0]}</span><span>${STRENGTH_LEVELS[STRENGTH_LEVELS.length - 1]}</span></div>`;
}

// Bibliothèque › Exercice et Progrès › Exercice. Sans repères choisis : le 1RM estimé et le rapport au poids
// du corps, sans palier (les repères hommes et femmes diffèrent trop pour en choisir un à la place de la
// personne) ; tant qu'elle n'a rien répondu, une ligne propose de choisir.
function strengthGroupHtml(name) {
  const lift = strengthLiftOf(name);
  if (!lift) return '';
  const title = `<div class="group-title">${t('strength.title')}</div>`;
  const kg = currentBodyKg();
  if (!kg) {
    return `${title}<div class="group"><button class="cell cell--nav" data-action="set-body-weight">
      <span class="cell__body"><span class="cell__title">${t('strength.addBodyweight')}</span>
        <span class="cell__sub">${t('strength.addBodyweightSub')}</span></span>${icon('chevron.right', 16)}</button></div>`;
  }
  const best = liftBestE1rm(data.history, lift);
  if (!best) {
    return `${title}<div class="group"><div class="cell"><span class="cell__body"><span class="cell__title">${t('strength.noE1rm')}</span>
      <span class="cell__sub">${t('strength.noE1rmSub')}</span></span></div></div>`;
  }
  const sex = strengthSex();
  const st = sex && strengthStanding(lift, best.e1rm, kg, sex);
  const ratio = Math.round(best.e1rm / kg * 100) / 100;
  const info = `<button class="info-btn" data-action="strength-info" aria-label="${t('strength.infoSr')}">i</button>`;
  if (!st) {
    const ask = data.strengthSex === undefined
      ? `<button class="cell cell--nav" data-action="set-strength-sex"><span class="cell__body"><span class="cell__title">${t('strength.askSex')}</span>
          <span class="cell__sub">${t('strength.askSexSub')}</span></span>${icon('chevron.right', 16)}</button>` : '';
    return `${title}
    <div class="group">
      <div class="cell"><span class="cell__body"><span class="cell__title num">${t('strength.e1rmVal', { w: fmtW(best.e1rm), unit: unitLbl() })}</span>
        <span class="cell__sub num">${t('strength.ratio', { r: fmtNum(ratio, 2) })}</span></span>${info}</div>
      ${ask}
    </div>
    ${ask || sex ? '' : `<div class="group-foot">${t('strength.sexFoot')}</div>`}`;
  }
  const next = st.next ? t('strength.nextAt', { level: st.next.label, w: fmtW(st.next.kg), unit: unitLbl() }) : t('strength.topReached');
  return `${title}
    <div class="group">
      <div class="cell"><span class="cell__body"><span class="cell__title strength-level">${esc(st.label)}</span>
        <span class="cell__sub num">${t('strength.e1rmVal', { w: fmtW(best.e1rm), unit: unitLbl() })} · ${t('strength.ratio', { r: fmtNum(st.ratio, 2) })}</span></span>${info}</div>
      <div class="cell strength-scale-cell"><div class="strength-scale-box">${strengthScaleHtml(st)}<div class="strength-scale__next num">${esc(next)}</div></div></div>
    </div>
    <div class="group-foot">${t(sex === 'female' ? 'strength.footFemale' : 'strength.footMale', { w: fmtW(kg), unit: unitLbl() })}</div>`;
}

// ── Bilan : niveau des exercices principaux de la séance (rien sans repères choisis) ──
function summaryStrengthHtml(h) {
  const kg = currentBodyKg(), sex = strengthSex();
  const rows = kg && sex ? sessionStrengthLevels(h, data.history, kg, sex) : [];
  if (!rows.length) return '';
  return `
        <div class="sum-section-title">${t('strength.title')}</div>
        <div class="sum-list">
          ${rows.map(r => `
            <div class="sum-row">
              <div class="sum-row__main"><div class="sum-row__name">${esc(exName(r.name))}</div>${r.up ? `<div class="sum-row__sub strength-up">${t('strength.newLevel')}</div>` : ''}</div>
              <div class="sum-row__val">${esc(r.standing.label)}</div>
            </div>`).join('')}
        </div>`;
}

// ── Réglages › Entraînement › Sexe (repères de force) ──
function strengthSexSettingHtml() {
  const v = data.strengthSex;
  return `<button class="cell cell--nav" data-action="set-strength-sex">
            ${cellIco('sex', 'gray')}
            <span class="cell__body"><span class="cell__title">${t('strength.sex')}</span>
              <span class="cell__sub">${t('strength.sexSub')}</span></span>
            <span class="cell__value"${v ? '' : ` aria-label="${t('strength.notSet')}"`}>${v ? STRENGTH_SEX_LABELS[v] : '—'}</span>
            ${icon('chevron.right', 16)}
          </button>`;
}

registerActions({
  'set-strength-sex': async () => {
    const v = await dialog({ type: 'sheet', title: t('strength.sex'),
      message: t('strength.sexMsg'),
      actions: [
        { label: t('strength.male'), value: 'male' },
        { label: t('strength.female'), value: 'female' },
        { label: t('strength.noneAction'), value: 'none' },
        { label: t('common.cancel'), value: null, style: 'cancel' },
      ] });
    if (!STRENGTH_SEXES.includes(v)) return;
    data.strengthSex = v;
    save(); render();
  },
  'strength-info': async () => {
    await dialog({ title: t('strength.title'),
      message: t('strength.info'),
      actions: [{ label: t('common.ok'), value: true, style: 'preferred' }] });
  },
});
