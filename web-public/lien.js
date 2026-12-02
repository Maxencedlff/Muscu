// Page des liens d'invitation de mdlf.app (lien.html) : sorte et valeur lues dans l'adresse, avec les règles de
// js/data/invite-links.js (que le site ne charge pas : ce dossier est publié seul). Valeur mal formée : page générale,
// sans code. Tout est écrit par textContent ; rien n'est envoyé nulle part.
'use strict';
(function () {
  var COACH = /^(?:[A-HJ-NP-Z2-9]{8}|[A-HJ-NP-Z2-9]{12})$/, USER = /^[a-z0-9][a-z0-9._]{1,18}[a-z0-9]$/, REF = /^[A-Z0-9]{3,20}$/;
  var m = location.pathname.match(/^\/([cpr])\/([^/]{1,40})\/?$/);
  var raw = '';
  try { raw = m ? decodeURIComponent(m[2]) : ''; } catch (e) { raw = ''; }
  var kind = m ? m[1] : '', value = '';
  if (kind === 'c') { value = raw.toUpperCase().replace(/[\s-]/g, ''); if (!COACH.test(value)) value = ''; }
  else if (kind === 'p') { value = raw.toLowerCase(); if (!USER.test(value)) value = ''; }
  else if (kind === 'r') { value = raw.normalize('NFKC').toUpperCase().replace(/[\s.\-_]/g, ''); if (!REF.test(value)) value = ''; }
  if (!value) return;
  var shown = kind === 'c' && value.length === 12 ? value.slice(0, 4) + '-' + value.slice(4, 8) + '-' + value.slice(8) : value;
  var texts = {
    c: ['Invitation coach', 'On t\'invite à rejoindre un coach sur MDLF Training, l\'app de musculation sur iPhone : il suivra tes séances.', 'Code coach', 'Ou, dans l\'app : Social › Rejoindre un coach, puis saisis ce code.'],
    p: ['Invitation d\'un ami', 'Retrouve ' + value + ' sur MDLF Training, l\'app de musculation sur iPhone.', 'Pseudo', 'Ou, dans l\'app : onglet Social, cherche ce pseudo.'],
    r: ['Code de parrainage', 'On t\'a donné un code pour MDLF Training, l\'app de musculation sur iPhone.', 'Code', 'Ou, dans l\'app : Réglages › Compte › Code d\'un coach ou d\'un ami, dans les 30 jours après la création du compte.'],
  }[kind];
  var $ = function (id) { return document.getElementById(id); };
  $('title').textContent = texts[0];
  $('lead').textContent = texts[1];
  $('codeLabel').textContent = texts[2];
  $('code').textContent = shown;
  $('manual').textContent = texts[3];
  $('codeBox').hidden = false;
  $('steps').hidden = false;
  document.title = texts[0] + ' · MDLF Training';
  $('copy').addEventListener('click', function () {
    var b = this;
    var done = function (ok) { b.textContent = ok ? 'Code copié' : 'Copie impossible : recopie-le'; };
    if (!navigator.clipboard) { done(false); return; }
    navigator.clipboard.writeText(shown).then(function () { done(true); }, function () { done(false); });
  });
})();
