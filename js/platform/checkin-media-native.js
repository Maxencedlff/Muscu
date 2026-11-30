'use strict';

// Pont vers le module natif de la vidéo et du message vocal d'un bilan (MdlfCheckinMedia,
// ios/App/App/CheckinMediaPlugin.swift ; docs/BILANS_MEDIA.md, données : js/data/checkin-media.js). Séparé de
// js/platform/native.js comme js/platform/plan-reader.js : un module de plus ne grossit pas le pont commun.
// Vidéo et message vocal joints à un bilan (docs/BILANS_MEDIA.md, js/data/checkin-media.js). Le module rend un
// fichier local (tmp/mdlf-media), petit et sans métadonnées ; le JS le lit par fileUrl(path), le chiffre, l'envoie,
// puis discard(path). Jamais d'exception : en cas d'échec, { canceled } (fermé sans choisir), { denied } (caméra ou
// micro refusés dans Réglages), { tooBig }, { busy }, { unavailable } (pas de caméra, hors app), { outdated }
// (coquille d'avant le module, méthode absente) ou { failed }.
// pickVideo({ source: 'camera' | 'library', maxSeconds }) → { path, durationMs, bytes, width, height, mime }
// startVoice({ maxSeconds }) → { started: true } ; stopVoice() → { path, durationMs, bytes, mime } ; cancelVoice() → {}
// iOS seulement (aucun module Android) ; available faux dans le navigateur et dans une coquille d'avant le module.
const NativeMedia = (() => {
  const cap = window.Capacitor;
  const hasCheckinMedia = !!(Native.isNative && Native.platform === 'ios' && cap?.isPluginAvailable?.('MdlfCheckinMedia'));
  const CheckinMedia = hasCheckinMedia ? cap.registerPlugin('MdlfCheckinMedia') : null;
  const quiet = promise => { promise?.catch?.(() => {}); };
  const fail = e => {
    const c = e?.code;
    if (c === 'CANCELED') return { canceled: true };
    if (c === 'DENIED') return { denied: true };
    if (c === 'TOO_BIG') return { tooBig: true };
    if (c === 'BUSY') return { busy: true };
    if (c === 'UNAVAILABLE') return { unavailable: true };
    if (c === 'UNIMPLEMENTED') return { outdated: true };
    return { failed: true };
  };
  const file = r => (r && typeof r.path === 'string' && r.path && Number.isFinite(Number(r.durationMs)) && Number.isFinite(Number(r.bytes))
    ? { path: r.path, durationMs: Math.round(Number(r.durationMs)), bytes: Math.round(Number(r.bytes)),
      width: Number.isFinite(Number(r.width)) ? Math.round(Number(r.width)) : 0, height: Number.isFinite(Number(r.height)) ? Math.round(Number(r.height)) : 0,
      mime: r.mime === 'audio/mp4' ? 'audio/mp4' : 'video/mp4' }
    : { failed: true });
  const off = () => (hasCheckinMedia ? null : { unavailable: true });
  const status = s => (['authorized', 'denied', 'restricted', 'notDetermined'].includes(s) ? s : 'notDetermined');
  const listen = (name, fn) => {
    if (!hasCheckinMedia) return () => {};
    let handle = null, gone = false;
    const p = CheckinMedia.addListener(name, d => { if (!gone) { try { fn(d); } catch { /* écran fermé */ } } });
    quiet(p?.then?.(h => { handle = h; if (gone) quiet(h?.remove?.()); }));
    return () => { gone = true; if (handle) quiet(handle.remove?.()); };
  };
  return {
    available: hasCheckinMedia,
    async status() {
      if (!hasCheckinMedia) return { camera: 'denied', microphone: 'denied', unavailable: true };
      try { const r = await CheckinMedia.status(); return { camera: status(r?.camera), microphone: status(r?.microphone) }; }
      catch (e) { return { camera: 'notDetermined', microphone: 'notDetermined', ...fail(e) }; }
    },
    async pickVideo({ source = 'library', maxSeconds = 60 } = {}) {
      if (off()) return off();
      try { return file(await CheckinMedia.pickVideo({ source: source === 'camera' ? 'camera' : 'library', maxSeconds })); } catch (e) { return fail(e); }
    },
    async startVoice({ maxSeconds = 120 } = {}) {
      if (off()) return off();
      try { const r = await CheckinMedia.startVoice({ maxSeconds }); return r?.started ? { started: true } : { failed: true }; } catch (e) { return fail(e); }
    },
    async stopVoice() {
      if (off()) return off();
      try { return file(await CheckinMedia.stopVoice()); } catch (e) { return fail(e); }
    },
    async cancelVoice() {
      if (!hasCheckinMedia) return {};
      try { await CheckinMedia.cancelVoice(); } catch { /* rien en cours */ }
      return {};
    },
    async discard(path) {
      if (!hasCheckinMedia || typeof path !== 'string' || !path) return {};
      try { await CheckinMedia.discard({ path }); } catch { /* effacé au prochain lancement (24 h) */ }
      return {};
    },
    // Écouteurs : chacun rend sa fonction de retrait (la feuille d'enregistrement les retire en se fermant)
    onLevel(cb) { return listen('voiceLevel', d => cb(Math.max(0, Math.min(1, Number(d?.level) || 0)))); },
    onEnded(cb) { return listen('voiceEnded', d => cb(d?.reason === 'limit' ? 'limit' : 'interrupted')); },
    // Adresse lisible par la vue web (capacitor://localhost/_capacitor_file_/…), null hors app
    fileUrl(path) {
      if (!hasCheckinMedia || typeof path !== 'string' || !path) return null;
      try { return cap.convertFileSrc(path); } catch { return null; }
    },
  };
})();
