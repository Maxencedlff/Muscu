// ═══════════════════════════════════════════════════════════
//  Réglages › Aide › Poser une question aux développeurs (écran « dev-contact », docs/QUESTIONS_DEV.md) : sujet,
//  message, adresse où répondre (celle du compte d'office), capture facultative, puis Envoyer. La version de l'app
//  est jointe d'office et dite sous le formulaire. Données et envoi : js/data/contact-dev.js.
//  Le brouillon reste en mémoire tant que l'app est ouverte (retour, hors ligne : rien n'est perdu).
// ═══════════════════════════════════════════════════════════
'use strict';

const contactDraft = { subject: '', message: '', email: null, shot: null, sending: false, sent: false, error: '' };
let contactVersionShown = '';

function contactSubjectsHtml() {
  return CONTACT_SUBJECTS.map(s => {
    const on = contactDraft.subject === s.key;
    return `<button class="cell contact-subject" data-action="contact-subject" data-key="${s.key}" role="radio" aria-checked="${on}">
          <span class="cell__body"><span class="cell__title">${esc(s.label)}</span></span>
          ${on ? `<span class="contact-subject__check" aria-hidden="true">${icon('checkmark', 18)}</span>` : ''}
        </button>`;
  }).join('');
}

function contactFormHtml() {
  const d = contactDraft;
  const email = d.email ?? (account.user?.email || '');
  const missing = contactMissing({ subject: d.subject, message: d.message, email });
  const n = contactMessageLength(d.message);
  return `
        <p class="scr-sub contact-lead">Une question, un problème, une idée : écris-nous. On te répond sous ${CONTACT_RESPONSE_DAYS} jours ouvrés.</p>
        <div class="group-title">Sujet</div>
        <div class="group" role="radiogroup" aria-label="Sujet">${contactSubjectsHtml()}</div>
        <div class="group-title"><label for="contactMessage">Ton message</label></div>
        <div class="group group--pad">
          <textarea id="contactMessage" class="ck-text contact-text" rows="6" maxlength="${CONTACT_MESSAGE_MAX}" placeholder="Explique en quelques phrases" aria-describedby="contactCount">${esc(d.message)}</textarea>
          <p class="contact-count num" id="contactCount">${n} / ${CONTACT_MESSAGE_MAX}</p>
        </div>
        <div class="group-title"><label for="contactEmail">Adresse pour te répondre</label></div>
        <div class="group group--pad">
          <input id="contactEmail" class="ck-text contact-email" type="email" inputmode="email" autocomplete="email" autocapitalize="none" spellcheck="false"
                 maxlength="${CONTACT_EMAIL_MAX}" placeholder="toi@exemple.fr" value="${esc(email)}">
        </div>
        <div class="group-foot">${email ? 'On ne s\'en sert que pour te répondre.' : 'Sans adresse, on ne pourra pas te répondre.'}</div>
        <div class="group-title">Capture d'écran (facultatif)</div>
        <div class="group">
          ${d.shot ? `<div class="cell contact-shot">
            <img class="contact-shot__img" src="${d.shot.url}" alt="Capture jointe">
            <span class="cell__body"><span class="cell__title">Capture jointe</span><span class="cell__sub">Réduite, sans ses métadonnées</span></span>
            <button class="social-pill" data-action="contact-shot-remove">Retirer</button>
          </div>` : `<button class="cell cell--action" data-action="contact-shot-pick">${icon('camera', 20)}<span class="cell__body"><span class="cell__title">Ajouter une capture</span></span></button>`}
        </div>
        <div class="group-foot">Vérifie qu'elle ne montre rien de privé. Joint d'office : la version de l'app${contactVersionShown ? ` (${esc(contactVersionShown)})` : ''}. Rien d'autre ne part : ni tes séances, ni ton poids, ni tes données Santé.</div>
        ${d.error ? `<p class="social-inline-error" role="alert">${esc(d.error)}</p>` : ''}
        <button class="btn btn--primary btn--full contact-send" data-action="contact-send" ${missing || d.sending ? 'disabled' : ''}>${d.sending ? 'Envoi…' : 'Envoyer'}</button>
        <div class="group-foot" id="contactMissing">${missing && !d.sending ? esc(missing) : ''}</div>`;
}

function renderDevContact() {
  const d = contactDraft;
  let body;
  if (!accountAvailable() || !account.user) {
    body = `
        <div class="social-hero">
          <span class="social-hero__icon" aria-hidden="true">${icon('text.bubble', 40)}</span>
          <h2 class="social-hero__title">Poser une question</h2>
          <p class="social-hero__sub">${accountAvailable() ? 'Connecte-toi pour nous écrire depuis l\'app. ' : ''}Tu peux aussi écrire à contact@mdlf.app.</p>
        </div>
        ${accountAvailable() ? '<button class="btn btn--primary btn--full" data-action="social-sign-in">Se connecter</button>' : ''}`;
  } else if (d.sent) {
    body = `
        <div class="social-hero contact-sent" role="status">
          <span class="social-hero__icon" aria-hidden="true">${icon('checkmark', 40)}</span>
          <h2 class="social-hero__title">Question envoyée</h2>
          <p class="social-hero__sub">Merci. On te répond sous ${CONTACT_RESPONSE_DAYS} jours ouvrés${d.email ?? account.user?.email ? ', par e-mail' : ''}.</p>
        </div>
        <button class="btn btn--secondary btn--full" data-action="contact-new">Poser une autre question</button>`;
  } else body = contactFormHtml();
  return `
    <div class="view view--grouped dev-contact-view">
      ${navBar({ title: 'Poser une question', large: false })}
      <div class="scr">${body}</div>
    </div>`;
}

// Seuls le compteur, le bouton et la phrase « ce qui manque » suivent la frappe (le champ garde le clavier)
function refreshContactControls() {
  const d = contactDraft, email = d.email ?? (account.user?.email || '');
  const missing = contactMissing({ subject: d.subject, message: d.message, email });
  const btn = $('.contact-send'), count = $('#contactCount'), m = $('#contactMissing');
  if (btn) btn.disabled = !!missing || d.sending;
  if (count) count.textContent = `${contactMessageLength(d.message)} / ${CONTACT_MESSAGE_MAX}`;
  if (m) m.textContent = missing;
}

document.addEventListener('input', e => {
  if (e.target.id === 'contactMessage') { contactDraft.message = e.target.value; contactDraft.error = ''; refreshContactControls(); }
  else if (e.target.id === 'contactEmail') { contactDraft.email = e.target.value; refreshContactControls(); }
});

SCREENS.set('dev-contact', {
  render: () => renderDevContact(),
  enter: async () => { contactVersionShown = (await contactAppVersion()) || ''; if (currentView() === 'dev-contact' && !contactDraft.sent && account.user) render(); },
});

registerActions({
  'go-dev-contact': () => { if (contactDraft.sent) Object.assign(contactDraft, { subject: '', message: '', shot: null, sent: false, error: '' }); navigate('dev-contact'); },
  'contact-subject': (e, el) => { if (!contactSubjectOk(el.dataset.key)) return; contactDraft.subject = el.dataset.key; haptic(); render(); },
  // Capture : le sélecteur de photos d'iOS (ou du navigateur), dans le geste ; l'image est redessinée et réduite ici
  'contact-shot-pick': () => {
    const inp = document.createElement('input');
    Object.assign(inp, { type: 'file', accept: 'image/*', className: 'visually-hidden', tabIndex: -1 });
    inp.setAttribute('aria-hidden', 'true');
    inp.addEventListener('change', async () => {
      const file = inp.files?.[0];
      inp.remove();
      if (!file) return;
      const shot = await contactShotFromFile(file);
      if (!shot) { showToast('Cette image ne peut pas être jointe', { error: true }); return; }
      contactDraft.shot = shot;
      if (currentView() === 'dev-contact') render();
    }, { once: true });
    document.body.append(inp);
    inp.click();
  },
  'contact-shot-remove': () => { contactDraft.shot = null; render(); },
  'contact-send': async () => {
    const d = contactDraft;
    if (d.sending) return;
    d.sending = true; d.error = ''; render();
    const r = await contactSend({ subject: d.subject, message: d.message, email: d.email ?? (account.user?.email || ''), shot: d.shot?.b64 || null });
    d.sending = false;
    if (r.ok) { haptic(); Object.assign(d, { sent: true, message: '', shot: null, subject: '' }); }
    else d.error = contactErrorText(r.kind);
    if (currentView() === 'dev-contact') render();
  },
  'contact-new': () => { Object.assign(contactDraft, { sent: false, error: '' }); render(); },
});
