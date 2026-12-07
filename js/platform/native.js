'use strict';

// Pont vers les fonctions natives quand l'app tourne dans sa coquille Capacitor : iOS (App Store) ou,
// en préparation, Android (Google Play, docs/ANDROID.md). Dans le navigateur (PWA), Native.isNative vaut
// false et chaque fonction ne fait rien : l'app web garde exactement son comportement.
//
// Android reprend les mêmes noms de modules qu'iOS quand l'équivalent existe (MdlfHealth : Health Connect,
// MdlfLiveActivity : notification du repos, MdlfStore : Google Play, MdlfAccount : compte Google). Ce qui n'existe que sur iOS
// (copie iCloud, Apple Music, icônes alternatives, compte Apple) est coupé ici sur Android, d'après
// Native.platform, sans rien changer pour iOS.
//
// Les modules natifs sont joints sans bundler : window.Capacitor (injecté par la coquille iOS)
// fournit registerPlugin(nom), qui relaie les appels vers le code Swift du module.

const Native = (() => {
  const cap      = window.Capacitor;
  // Sans le runtime JS de Capacitor (registerPlugin), l'app se comporte comme la version web
  const isNative = !!cap?.isNativePlatform?.() && typeof cap.registerPlugin === 'function';
  const plugin   = name => (isNative ? cap.registerPlugin(name) : null);
  // 'ios', 'android' ou 'web'. Une coquille sans getPlatform (jamais vu) est une coquille iOS.
  const platform  = isNative ? (cap.getPlatform?.() === 'android' ? 'android' : 'ios') : 'web';
  const isAndroid = platform === 'android';
  // Copie iCloud de l'app : iOS seulement (Android : sauvegarde Google du fichier de copie, voir backup)
  const hasCloud  = isNative && !isAndroid;
  // Copie de sécurité ppl_v2.json : Documents de l'app sur iOS ; sur Android, le dossier privé de l'app
  // (« DATA »), seul inclus dans la sauvegarde Google (android/app/src/main/res/xml/data_extraction_rules.xml).
  // « DOCUMENTS » y serait le dossier Documents partagé du téléphone, illisible après une réinstallation.
  const BACKUP_DIR = isAndroid ? 'DATA' : 'DOCUMENTS';
  // Abonnements Google Play : le module Android existe (StorePlugin.kt), mais le serveur ne vérifie pas encore
  // ses achats (verify-purchase-android, docs/ANDROID.md, 5). Tant que c'est faux, rien ne s'achète sur Android :
  // l'écran d'abonnement le dit (Native.store.soon), sans aucun texte d'Apple. À passer à true avec le serveur.
  const ANDROID_BILLING_READY = false;

  const Haptics            = plugin('Haptics');
  const LocalNotifications = plugin('LocalNotifications');
  const KeepAwake          = plugin('KeepAwake');
  const StatusBar          = plugin('StatusBar');
  const SplashScreen       = plugin('SplashScreen');
  const Filesystem         = plugin('Filesystem');
  const Share              = plugin('Share');
  const Health             = plugin('MdlfHealth');   // module Swift de l'app (ios/App/App/HealthPlugin.swift)
  const Music              = plugin('MdlfMusic');    // module Swift de l'app (ios/App/App/MusicPlugin.swift)
  const LiveActivity       = plugin('MdlfLiveActivity'); // module Swift de l'app (ios/App/App/LiveActivityPlugin.swift)
  const AppIcon            = plugin('MdlfAppIcon');   // module Swift de l'app (ios/App/App/AppIconPlugin.swift)
  const Cloud              = plugin('MdlfCloudBackup'); // module Swift de l'app (ios/App/App/CloudBackupPlugin.swift)
  const Sound              = plugin('MdlfSound');     // module Swift de l'app (ios/App/App/SoundPlugin.swift), build 22 et suivantes
  const Account            = plugin('MdlfAccount');   // module Swift de l'app (ios/App/App/AccountPlugin.swift), build 25 et suivantes
  const Store              = plugin('MdlfStore');     // module Swift de l'app (ios/App/App/StorePlugin.swift), abonnements StoreKit 2
  const Push               = plugin('MdlfPush');      // module Swift de l'app (ios/App/App/PushPlugin.swift), build qui suit le 31/10/2026
  const Watch              = plugin('MdlfWatch');     // module Swift de l'app (ios/App/AppExtras/WatchPlugin.swift), build avec l'Apple Watch
  const Widget             = plugin('MdlfWidget');    // module Swift de l'app (ios/App/AppExtras/WidgetPlugin.swift), même build
  const Shortcuts          = plugin('MdlfShortcuts'); // module Swift de l'app (ios/App/AppExtras/ShortcutsPlugin.swift), même build
  const Vault              = plugin('MdlfVault');     // module Swift de l'app (ios/App/App/VaultPlugin.swift), build qui suit la 31
  const AgeRange           = plugin('MdlfAgeRange');  // module Swift de l'app (ios/App/App/AgeRangePlugin.swift), build qui suit la 37
  const Scanner            = plugin('MdlfScanner');   // module Swift de l'app (ios/App/App/ScannerPlugin.swift), build qui suit le 09/11/2026
  const VisioCall          = plugin('MdlfVisioCall'); // module Swift de l'app (ios/App/App/VisioCallPlugin.swift), build de la sonnerie app fermée
  // Module présent dans la coquille installée (une mise à jour à chaud peut arriver avant la build qui l'apporte)
  const has          = name => isNative && !!cap.isPluginAvailable?.(name);
  const hasWatch     = has('MdlfWatch');
  const hasWidget    = has('MdlfWidget');
  const hasShortcuts = has('MdlfShortcuts');
  const hasVault     = has('MdlfVault');
  const hasAgeRange  = has('MdlfAgeRange');
  const hasScanner   = has('MdlfScanner');
  const hasVisioCall = has('MdlfVisioCall') && !isAndroid;
  // MdlfSound sait baisser la musique et rendre son état (méthode diagnostics, build 68 et suivantes)
  const soundHas = name => isNative && !!cap.PluginHeaders?.find?.(h => h?.name === 'MdlfSound')?.methods?.some?.(m => m?.name === name);
  const soundCanDuck = soundHas('diagnostics');
  // … et se diagnostiquer en mesurant le niveau joué, se remettre en état sans duck (selfTest et « reset »,
  // build du 21/11/2026)
  const soundCanSelfTest = soundHas('selfTest');

  // Rejet de Share.share (@capacitor/share, SharePlugin.swift : completionWithItemsHandler) traduit
  // en résultat. « Share canceled » : feuille fermée sans choisir d'app. « Error sharing item » :
  // une app a été choisie mais son extension a renvoyé une erreur après coup. On le traite comme un
  // partage remis à l'app ('handed') : l'aperçu se ferme, sans toast. 'failed' reste pour l'échec
  // avant la feuille (fichier non écrit, feuille déjà ouverte).
  function shareOutcome(e) {
    const msg = String(e?.message || e);
    if (/cancel/i.test(msg)) return 'cancelled';
    if (/error sharing item/i.test(msg)) return 'handed';
    return 'failed';
  }
  const Updater            = plugin('CapacitorUpdater'); // @capgo/capacitor-updater (mises à jour à chaud)
  const AppInfo            = plugin('App');              // @capacitor/app : numéro de build installé

  // Un module natif indisponible ou en erreur ne doit jamais casser l'app web
  const quiet = promise => { promise?.catch?.(() => {}); };

  // Coffre à photos : appel au module, réponse réduite à { key } ou à la raison de l'échec
  const VAULT_ERRORS = { CANCELED: 'canceled', NOT_FOUND: 'missing', NO_PASSCODE: 'nopasscode' };
  const vaultCall = async (method, reason, id) => {
    if (!hasVault) return { failed: true };
    try {
      const r = await Vault[method]({ reason, id });
      return typeof r?.key === 'string' && r.key ? { key: r.key } : { failed: true };
    } catch (e) { return { [VAULT_ERRORS[e?.code] || 'failed']: true }; }
  };

  const getItem = key => { try { return localStorage.getItem(key); } catch { return null; } };
  const setItem = (key, value) => { try { localStorage.setItem(key, value); return true; } catch { return false; } };

  // Nombre de séances d'un JSON de ppl_v2 (0 si illisible)
  const sessionCount = json => {
    try { const h = JSON.parse(json)?.history; return Array.isArray(h) ? h.length : 0; } catch { return 0; }
  };

  // Copie iCloud clé-valeur SANS donnée de santé saisie à la main. Règle 5.1.3(ii) de l'App Store : « may
  // not store personal health information in iCloud ». Poids du corps (réglage, pesées, poids noté avec
  // chaque séance), mensurations, repas cochés (journal de la diète), eau bue (waterLog) et sexe restent sur l'iPhone : stockage
  // de l'app et fichier ppl_v2.json des Documents (inclus dans la sauvegarde de l'iPhone, que l'utilisateur
  // règle et peut chiffrer), plus l'export. Les données de Santé n'entrent déjà jamais dans data
  // (js/data/measures.js, storableBodyKg). Toutes ces clés sont aussi dans SYNC_LOCAL_ONLY (jamais sur le
  // serveur). Choix justifié dans docs/REVUE_APPLE.md (« Copie iCloud »).
  const CLOUD_PRIVATE_KEYS = ['bodyWeightKg', 'bodyWeightLog', 'bodyMeasures', 'dietLog', 'strengthSex', 'birthYear', 'heightCm', 'dietEstSex', 'waterLog', 'saltLog'];
  const CLOUD_PRIVATE_SESSION_KEYS = ['bodyKg'];
  const hasOwn = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
  // JSON envoyé à iCloud : le même texte s'il n'a aucune clé privée (empreinte inchangée), sinon une copie
  // sans elles. Les copies iCloud déjà écrites avec ces clés sont remplacées au premier enregistrement qui
  // suit (l'empreinte du texte filtré diffère de celle retenue), sans rien à faire.
  const cloudCopy = json => {
    let d;
    try { d = JSON.parse(json); } catch { return json; }
    if (!d || typeof d !== 'object' || Array.isArray(d)) return json;
    const history = Array.isArray(d.history) ? d.history : [];
    const marked = h => h && typeof h === 'object' && CLOUD_PRIVATE_SESSION_KEYS.some(k => hasOwn(h, k));
    if (!CLOUD_PRIVATE_KEYS.some(k => hasOwn(d, k)) && !history.some(marked)) return json;
    CLOUD_PRIVATE_KEYS.forEach(k => { delete d[k]; });
    if (history.some(marked)) {
      d.history = history.map(h => {
        if (!marked(h)) return h;
        const c = { ...h };
        CLOUD_PRIVATE_SESSION_KEYS.forEach(k => { delete c[k]; });
        return c;
      });
    }
    return JSON.stringify(d);
  };
  // Reprise d'une copie iCloud : les clés privées de cet iPhone (absentes d'une copie récente) sont gardées
  const withDevicePrivate = (cloudJson, deviceJson) => {
    let cloud, device;
    try { cloud = JSON.parse(cloudJson); device = JSON.parse(deviceJson); } catch { return cloudJson; }
    if (!cloud || typeof cloud !== 'object' || Array.isArray(cloud) || !device || typeof device !== 'object') return cloudJson;
    const keep = CLOUD_PRIVATE_KEYS.filter(k => hasOwn(device, k) && !hasOwn(cloud, k) && device[k] != null);
    if (!keep.length) return cloudJson;
    keep.forEach(k => { cloud[k] = device[k]; });
    return JSON.stringify(cloud);
  };

  // Empreinte d'un texte (longueur + FNV-1a 32 bits) : sert à ne pas renvoyer à iCloud ce qu'il a déjà
  const fingerprint = text => {
    let h = 0x811c9dc5;
    for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 0x01000193); }
    return `${text.length}:${(h >>> 0).toString(16)}`;
  };

  const REST_NOTIF_ID = 1;           // une seule notification de repos à la fois
  const BACKUP_FILE   = 'ppl_v2.json';
  // Android : copie pour la sauvegarde Google, SANS poids, mensurations, repas ni sexe (cloudCopy), comme la copie
  // iCloud. Seul fichier de la sauvegarde dans le nuage (res/xml/data_extraction_rules.xml) ; ppl_v2.json, complet,
  // ne passe que d'un téléphone à l'autre (transfert direct) et reste la copie de sécurité locale.
  const GOOGLE_BACKUP_FILE = 'ppl_v2_cloud.json';
  const CLOUD_WAIT_MS = 2500;        // premier lancement : attente de la copie iCloud (écran de démarrage)
  const CLOUD_READY   = 'ppl_cloud_ready'; // '1' : la copie iCloud peut être écrite (gardé d'un lancement à l'autre)
  const CLOUD_SENT    = 'ppl_cloud_sent';  // empreinte du dernier JSON accepté par iCloud
  let notifPermission = null;        // 'granted' | 'denied' | null (pas encore demandé)
  let backupTimer     = null;

  // Lu avant que store.js ne crée une donnée par défaut : sans donnée locale au démarrage,
  // la copie de sécurité ne doit pas être écrasée avant d'avoir tenté de la restaurer (boot).
  const localAtStart = getItem('ppl_v2');
  const hadLocalData = !!localAtStart;
  let backupEnabled  = hadLocalData;
  // Copie iCloud : jamais écrasée par une donnée sans séance tant qu'on ne sait pas ce qu'elle
  // contient (réinstallation, iCloud lent ou hors ligne). Ouverte une fois pour toutes quand iCloud
  // a répondu, dès la première séance, ou d'emblée pour qui avait déjà des séances.
  let cloudReady     = hasCloud && (getItem(CLOUD_READY) === '1' || sessionCount(localAtStart) > 0);
  let cloudErase     = false;   // « Supprimer toutes les données » : vider aussi la copie iCloud
  if (cloudReady) setItem(CLOUD_READY, '1');

  const openCloud = () => { if (!cloudReady) { cloudReady = true; setItem(CLOUD_READY, '1'); } };

  // Lancement qui suit une restauration (Documents ou iCloud) : l'écran Bienvenue n'est pas montré
  // (js/data/account-auth.js, firstScreen). Marque lue une fois puis effacée.
  const RESTORED_MARK = 'ppl_restored';
  const restoredAtBoot = (() => {
    try { const v = sessionStorage.getItem(RESTORED_MARK) === '1'; sessionStorage.removeItem(RESTORED_MARK); return v; }
    catch { return false; }
  })();

  // Remet une copie dans le stockage web puis recharge l'app ; plus aucune écriture d'ici là
  const restore = json => {
    clearTimeout(backupTimer);
    const was = backupEnabled;
    backupEnabled = false;
    if (setItem('ppl_v2', json)) {
      try { sessionStorage.setItem(RESTORED_MARK, '1'); } catch { /* écran Bienvenue évité par les séances restaurées */ }
      location.reload(); return true;
    }
    backupEnabled = was;
    return false;
  };

  // Copie iCloud : attend au plus waitMs la première synchronisation (réinstallation).
  // Renvoie { json, synced } ; json null si iCloud n'a pas de copie (ou n'a pas encore répondu).
  const readCloud = async waitMs => {
    try {
      const r = await Cloud.load({ waitMs });
      const json = typeof r?.data === 'string' && r.data.length > 2 ? r.data : null;
      return { json, synced: !!r?.synced || !!json };
    } catch { return { json: null, synced: false }; }
  };

  // Copie iCloud arrivée (ou lue) alors que l'écriture était encore fermée : reprise si elle a des
  // séances et l'iPhone aucune (une séance en cours, gardée à part, reprend après le rechargement)
  const adoptCloud = json => {
    const device = getItem('ppl_v2');
    if (sessionCount(json) > 0 && sessionCount(device) === 0 && restore(withDevicePrivate(json, device))) return;
    openCloud();
  };

  // Envoi à iCloud : rien tant que l'écriture est fermée, rien si iCloud a déjà ce JSON (ex.
  // l'enregistrement de chaque démarrage, qui ferait gagner un vieil iPhone juste ouvert)
  const pushCloud = json => {
    if (!hasCloud) return;
    const sessions = sessionCount(json);
    if (sessions > 0) openCloud();
    if (!cloudReady) return;
    const data = cloudCopy(json);   // sans poids, mensurations, repas ni sexe (règle 5.1.3(ii))
    const print = fingerprint(data);
    if (!cloudErase && print === getItem(CLOUD_SENT)) return;
    const force = cloudErase;
    cloudErase = false;
    Promise.resolve(Cloud.save({ data, sessions, force }))
      .then(r => { if (r?.saved) setItem(CLOUD_SENT, print); })
      .catch(() => {});
  };

  // Filet de sécurité : l'écran de démarrage disparaît même si le rendu échoue
  if (isNative) setTimeout(() => quiet(SplashScreen.hide()), 4000);

  return {
    isNative,
    platform,
    restoredAtBoot,

    // Retour haptique du Taptic Engine : 'light' au toucher, 'success' en fin de repos ou de séance
    haptic(kind = 'light') {
      if (!isNative) return false;
      if (kind === 'success') quiet(Haptics.notification({ type: 'SUCCESS' }));
      else quiet(Haptics.impact({ style: kind === 'medium' ? 'MEDIUM' : 'LIGHT' }));
      return true;
    },

    // Écran toujours allumé pendant une séance (remplace le Wake Lock du navigateur)
    keepAwake(on) {
      if (!isNative) return false;
      quiet(on ? KeepAwake.keepAwake() : KeepAwake.allowSleep());
      return true;
    },

    // Texte de la barre d'état : clair sur fond sombre, sombre sur fond clair
    statusBar(darkBackground) {
      if (isNative) quiet(StatusBar.setStyle({ style: darkBackground ? 'DARK' : 'LIGHT' }));
    },

    hideSplash() {
      if (isNative) quiet(SplashScreen.hide({ fadeOutDuration: 200 }));
    },

    // Notification de fin de repos, même téléphone verrouillé ou app en arrière-plan.
    // L'autorisation est demandée la première fois qu'un repos démarre (au moment où elle a du sens).
    async scheduleRestEnd(endTime, body, title = 'Repos terminé') {
      if (!isNative || !(endTime > Date.now() + 1000)) return;
      try {
        if (notifPermission === null) {
          const cur = await LocalNotifications.checkPermissions();
          notifPermission = cur.display === 'granted' ? 'granted'
            : (await LocalNotifications.requestPermissions()).display;
        }
        if (notifPermission !== 'granted') return;
        await LocalNotifications.cancel({ notifications: [{ id: REST_NOTIF_ID }] });
        await LocalNotifications.schedule({ notifications: [{
          id: REST_NOTIF_ID,
          title,
          body,
          // Sans « sound », iOS présente la notification en silence (plugin : content.sound reste vide).
          // Nom sans fichier correspondant : iOS joue le son de notification par défaut.
          sound: 'default',
          schedule: { at: new Date(endTime), allowWhileIdle: true },
        }] });
      } catch {}
    },

    // Autorisation des notifications ('granted', 'denied', 'prompt'…), sans rien demander ; null hors app
    async notificationPermission() {
      if (!isNative) return null;
      try { return (await LocalNotifications.checkPermissions()).display || null; } catch { return null; }
    },

    // Autorisation des notifications, demandée si iOS ne l'a encore jamais demandée ('granted', 'denied'…) ; null hors app
    async requestNotificationPermission() {
      if (!isNative) return null;
      try {
        const cur = await LocalNotifications.checkPermissions();
        notifPermission = cur.display === 'granted' ? 'granted' : cur.display === 'denied' ? 'denied' : (await LocalNotifications.requestPermissions()).display;
        return notifPermission;
      } catch { return null; }
    },

    // Rappels des défis (js/features/defis-ui.js, defiReminderPlan) : la liste remplace les précédents (identifiants 7100
    // à 7199), seulement si les notifications sont déjà accordées (jamais de demande d'iOS d'ici)
    async scheduleDefiReminders(list) {
      if (!isNative) return;
      try {
        const ids = Array.from({ length: 100 }, (_, i) => ({ id: 7100 + i }));
        await LocalNotifications.cancel({ notifications: ids });
        if ((await LocalNotifications.checkPermissions()).display !== 'granted' || !list.length) return;
        await LocalNotifications.schedule({ notifications: list.slice(0, 64).map(n => ({
          id: n.id, title: n.title, body: n.body, sound: 'default', schedule: { at: new Date(n.at), allowWhileIdle: true } })) });
      } catch {}
    },

    // Rappels des visios planifiées (js/features/visio-ui.js, visioReminderPlan) : la liste remplace les précédents
    // (identifiants 7200 à 7263), seulement si les notifications sont déjà accordées (la demande se fait ailleurs, au
    // moment où elle a du sens : une visio acceptée ou proposée)
    async scheduleVisioReminders(list) {
      if (!isNative) return;
      try {
        const ids = Array.from({ length: 64 }, (_, i) => ({ id: 7200 + i }));
        await LocalNotifications.cancel({ notifications: ids });
        if ((await LocalNotifications.checkPermissions()).display !== 'granted' || !list.length) return;
        await LocalNotifications.schedule({ notifications: list.slice(0, 64).map(n => ({ id: n.id, title: n.title, body: n.body, sound: 'default',
          schedule: { at: new Date(n.at), allowWhileIdle: true }, extra: { visio: n.call, key: n.key } })) });   // extra : pour le toucher
      } catch {}
    },
    // Toucher d'un rappel de visio → cb({ call, key }) (module LocalNotifications déjà dans l'app : rien de natif à refaire)
    onVisioReminderTap(cb) { if (isNative && typeof LocalNotifications?.addListener === 'function') quiet(LocalNotifications.addListener('localNotificationActionPerformed', a => {
      const x = a?.notification?.extra; if (typeof x?.visio === 'string' && typeof x.key === 'string') { try { cb({ call: x.visio, key: x.key }); } catch { /* écran absent */ } } })); },

    cancelRestEnd() {
      if (isNative) quiet(LocalNotifications.cancel({ notifications: [{ id: REST_NOTIF_ID }] }));
    },

    // Deux copies de sécurité des données :
    //  - ppl_v2.json dans les Documents de l'app (le stockage web d'iOS peut être vidé dans de rares
    //    cas), complet, inclus dans la sauvegarde de l'iPhone ;
    //  - la copie iCloud de l'app (MdlfCloudBackup), qui survit à la suppression de l'app et revient
    //    sur un nouvel iPhone, SANS poids, mensurations, repas ni sexe (cloudCopy, règle 5.1.3(ii)).
    //    Une donnée sans séance n'y est écrite qu'une fois iCloud consulté.
    // Android : ppl_v2.json complet dans le dossier privé de l'app (transfert direct vers un nouveau téléphone),
    // et ppl_v2_cloud.json, filtré comme la copie iCloud, seul envoyé à la sauvegarde Google.
    backup(json) {
      if (!isNative || !backupEnabled) return;
      clearTimeout(backupTimer);
      backupTimer = setTimeout(() => {
        quiet(Filesystem.writeFile({ path: BACKUP_FILE, data: json, directory: BACKUP_DIR, encoding: 'utf8' }));
        if (isAndroid) quiet(Filesystem.writeFile({ path: GOOGLE_BACKUP_FILE, data: cloudCopy(json), directory: BACKUP_DIR, encoding: 'utf8' }));
        pushCloud(json);
      }, 800);
    },

    // « Supprimer toutes les données » : le prochain enregistrement vide aussi la copie iCloud
    // (sans ce drapeau, iOS refuse d'écrire une donnée sans séance par-dessus une copie qui en a)
    eraseCloudOnNextSave() {
      if (isNative) cloudErase = true;
    },

    // Au démarrage, stockage web vide (premier lancement, réinstallation, stockage vidé par iOS) :
    // la copie des Documents, sinon la copie iCloud, est remise en place et l'app recharge.
    // Renvoie true si un rechargement est lancé. Tant que l'écriture iCloud est fermée, une copie
    // iCloud arrivée plus tard (ou au lancement suivant) est encore reprise s'il n'y a aucune séance.
    async boot() {
      if (!isNative) return false;
      if (!hadLocalData) {
        const file = await this.readBackup();
        if (file && restore(file)) return true;
        if (!file && hasCloud) {
          const { json, synced } = await readCloud(CLOUD_WAIT_MS);
          if (json && restore(json)) return true;
          if (synced) openCloud();
        }
        backupEnabled = true;
      }
      // Changement venu d'iCloud (autre iPhone, autre compte) : l'empreinte ne dit plus ce
      // qu'iCloud contient, le prochain enregistrement renverra la donnée de cet iPhone
      if (!hasCloud) return false;
      quiet(Cloud.addListener?.('change', ({ data } = {}) => {
        setItem(CLOUD_SENT, '');
        if (!cloudReady) adoptCloud(data);
      }));
      if (!cloudReady) {
        if (hadLocalData) {
          readCloud(0).then(({ json, synced }) => {
            if (cloudReady) return;
            if (json) adoptCloud(json);
            else if (synced) openCloud();
          });
        }
      }
      return false;
    },

    // Apple Santé (iOS) ou Health Connect (Android) : autorisation, entraînement « Musculation », pesées
    // (kg), courses et sorties vélo. Mêmes réponses sur les deux. Hors app : rien.
    health: {
      // Nom montré dans les Réglages
      name: isAndroid ? 'Health Connect' : 'Apple Santé',
      // workouts : false pour ne demander que le poids et l'écriture (sans la lecture des courses et du vélo).
      // → { available, workouts } (écriture des séances accordée) ; Android ajoute workoutsRead (lecture
      // des courses et du vélo accordée), qu'iOS ne peut pas dire.
      async authorize({ workouts = true } = {}) {
        if (!isNative) return { available: false, workouts: false };
        try { return await Health.requestAuthorization({ workouts }); } catch { return { available: false, workouts: false }; }
      },
      // Fenêtre d'autorisation encore à montrer pour un type : 'shouldRequest', 'unnecessary' (tout a été
      // demandé, quelle que soit la réponse, sur iOS comme sur Android) ou 'unknown' (échec, build
      // antérieure sans la méthode, navigateur). Ne montre rien.
      // which : 'request' (poids, écriture, courses et vélo) ou 'extra' (sommeil et distances du cardio,
      // build iOS qui suit le 31/10/2026 : 'unknown' sur une build antérieure et sur Android).
      async requestStatus(which = 'request') {
        if (!isNative) return 'unknown';
        try { return (await Health.authorizationStatus())[which] || 'unknown'; } catch { return 'unknown'; }
      },
      async saveWorkout({ start, end, kcal = 0 }) {
        if (!isNative) return false;
        try { return !!(await Health.saveWorkout({ start, end, kcal })).saved; } catch { return false; }
      },
      // Séance détaillée (js/data/health-export.js : un entraînement par type, pauses, énergie, distance).
      // → { saved, total } ; 'unimplemented' sur une build antérieure (l'appelant écrit alors la séance
      // comme avant, en un seul entraînement « Musculation ») ; null en cas d'échec.
      async saveWorkouts(id, workouts) {
        if (!isNative) return null;
        try { const r = await Health.saveWorkouts({ id, workouts }); return { saved: r.saved | 0, total: r.total | 0 }; }
        catch (e) { return e?.code === 'UNIMPLEMENTED' ? 'unimplemented' : null; }
      },
      // Sommeil des `days` dernières nuits : [{ start, end, stage }] ; null si la lecture a échoué. Build
      // antérieure (méthode absente) : liste vide.
      async sleep(days = 8) {
        if (!isNative) return [];
        try { return (await Health.sleep({ days })).samples || []; }
        catch (e) { return e?.code === 'UNIMPLEMENTED' ? [] : null; }
      },
      // Pesées des `days` derniers jours, la plus récente d'abord ; null si la lecture a échoué
      // (Santé pas encore prête au lancement…) : l'appelant ne doit pas garder ce résultat
      async bodyMass(days = 90) {
        if (!isNative) return [];
        try { return (await Health.bodyMass({ days })).samples || []; } catch { return null; }
      },
      // Courses et sorties vélo des `days` derniers jours (Apple Watch, Strava…), la plus récente d'abord ;
      // null si la lecture a échoué. Module d'une build antérieure (méthode absente) : liste vide.
      async workouts(days = 60) {
        if (!isNative) return [];
        try { return (await Health.workouts({ days })).workouts || []; }
        catch (e) { return e?.code === 'UNIMPLEMENTED' ? [] : null; }
      },
      // ── Partage avec le coach : pas, sommeil, cardio (build iOS du 25/11/2026, docs/SANTE_COACH.md) ──
      // La coquille sait-elle les lire ? true seulement si authorizationStatus rend la clé days (build qui
      // l'apporte) ; false dans le navigateur, sur Android et sur une build antérieure. Ne montre rien.
      async daysSupported() {
        if (!isNative || isAndroid) return false;
        try { const r = await Health.authorizationStatus(); return r?.available === true && typeof r.days === 'string'; }
        catch { return false; }
      },
      // Fenêtre d'iOS pour lire les pas, le sommeil et les entraînements (rien en écriture), seulement au geste qui
      // coche le partage. → true si la demande a pu être faite (iOS ne dit jamais si la lecture est accordée).
      async authorizeDays() {
        if (!isNative || isAndroid) return false;
        try { return (await Health.requestDaysAuthorization())?.available === true; } catch { return false; }
      },
      // Pas par jour et entraînements cardio des `days` derniers jours : { steps: [{ day, steps }],
      // workouts: [{ start, end, duration, activity }] } ; null si la lecture a échoué ou si la méthode manque.
      async activityDays(days = 7) {
        if (!isNative || isAndroid) return null;
        try {
          const r = await Health.activityDays({ days });
          return { steps: Array.isArray(r?.steps) ? r.steps : [], workouts: Array.isArray(r?.workouts) ? r.workouts : [] };
        } catch { return null; }
      },
    },

    // Notifications push (APNs). Hors app, sur Android (pas de module) ou build antérieure sans le module :
    // available() vaut false et rien
    // ne se passe. permission() : 'prompt' | 'granted' | 'denied' | 'unavailable' (sans rien montrer) ;
    // requestPermission() ouvre la fenêtre d'iOS si elle n'a jamais été montrée (appelé seulement après un
    // toucher sur un interrupteur de Réglages › Notifications). register() : { token, environment } ou null.
    push: {
      async available() {
        if (!isNative) return false;
        try { await Push.permission(); return true; } catch { return false; }
      },
      async permission() {
        if (!isNative) return 'unavailable';
        try { return (await Push.permission()).permission || 'prompt'; } catch { return 'unavailable'; }
      },
      async requestPermission() {
        if (!isNative) return 'unavailable';
        try { return (await Push.requestPermission()).permission || 'denied'; } catch { return 'unavailable'; }
      },
      async register() {
        if (!isNative) return null;
        try {
          const r = await Push.register();
          return typeof r?.token === 'string' ? { token: r.token, environment: r.environment === 'sandbox' ? 'sandbox' : 'production' } : null;
        } catch { return null; }
      },
      async openSettings() {
        if (!isNative) return false;
        try { return !!(await Push.openSettings()).opened; } catch { return false; }
      },
      // Toucher d'une notification ({ kind, ref }) : gardé par iOS jusqu'à cet abonnement (lancement à froid)
      onTap(cb) { if (isNative && Push) quiet(Push.addListener('tap', cb)); },
      // Notification reçue app ouverte : l'état (badges) est relu
      onReceive(cb) { if (isNative && Push) quiet(Push.addListener('received', cb)); },
    },

    // Visio qui sonne app fermée (docs/VISIO.md, 5 ter) : push VoIP (PushKit) et écran d'appel d'iOS (CallKit). available :
    // faux dans le navigateur, sur Android et dans une coquille sans le module (l'app sonne alors seulement ouverte).
    //   status()            : { available, reason } ; reason 'region' : magasin chinois, CallKit coupé (règle d'Apple)
    //   register({ url, key }) : { token, environment, secret } (jeton VoIP, secret d'appareil du trousseau) ou null ;
    //                         url et clé publique du serveur, gardées par l'iPhone pour Refuser et Répondre sans vue web
    //   answer(call)        : l'app a décroché elle-même un appel que l'écran d'iOS fait sonner (il passe en cours)
    //   ended(call, reason) : appel fini ici ou ailleurs ('remote', 'answeredElsewhere', 'declinedElsewhere',
    //                         'ended', 'failed') : l'écran d'iOS se ferme sans rien renvoyer au serveur
    //   onEvent(cb)         : { type: incoming | answer | end | mute | audio | reset, call, … }, gardés par iOS jusqu'à
    //                         l'abonnement (appel décroché app fermée)
    visioCall: {
      available: hasVisioCall,
      async status() {
        if (!hasVisioCall) return { available: false, reason: 'missing' };
        try {
          const r = await VisioCall.status();
          return { available: r?.available === true, reason: typeof r?.reason === 'string' ? r.reason : null };
        } catch { return { available: false, reason: 'error' }; }
      },
      async register({ url, key }) {
        if (!hasVisioCall) return null;
        try {
          const r = await VisioCall.register({ url, key });
          const hex = (v, min, max) => typeof v === 'string' && new RegExp(`^[0-9a-f]{${min},${max}}$`).test(v);
          return hex(r?.token, 64, 200) && hex(r?.secret, 64, 64)
            ? { token: r.token, environment: r.environment === 'sandbox' ? 'sandbox' : 'production', secret: r.secret } : null;
        } catch { return null; }
      },
      answer(call) { if (hasVisioCall) quiet(VisioCall.answer({ call })); },
      ended(call, reason = 'ended') { if (hasVisioCall) quiet(VisioCall.ended({ call, reason })); },
      onEvent(cb) {
        if (hasVisioCall) quiet(VisioCall.addListener('call', e => { try { cb(e); } catch { /* écran absent */ } }));
      },
    },

    // Apple Music : morceau en cours et commandes du lecteur de l'app Musique. Hors app et sur Android : rien.
    music: {
      available: isNative && !isAndroid,
      async authorize() {
        if (!isNative) return false;
        try { return !!(await Music.requestAuthorization()).granted; } catch { return false; }
      },
      async nowPlaying() {
        if (!isNative) return null;
        try { return await Music.nowPlaying(); } catch { return null; }
      },
      async command(name) {   // 'play' | 'pause' | 'next' | 'previous'
        if (!isNative) return null;
        try { return await Music[name](); } catch { return null; }
      },
      onChange(cb) {
        if (isNative) quiet(Music.addListener('change', cb));
      },
    },

    // Live Activity du repos (écran verrouillé, Dynamic Island). Hors app : rien.
    // state = { endTime (ms), total (s), title, color, next: { exercise, set, of, load } | null }
    liveActivity: {
      start(state)  { if (!isNative) return false; quiet(LiveActivity.start(state)); return true; },
      update(state) { if (!isNative) return false; quiet(LiveActivity.update(state)); return true; },
      end()         { if (!isNative) return false; quiet(LiveActivity.end()); return true; },
    },

    // Apple Watch (WatchConnectivity) : la séance en cours part vers la montre, ses gestes reviennent.
    // available : faux dans le navigateur et dans une coquille plus ancienne que le module (une mise à
    // jour à chaud peut arriver avant la build) : rien n'est alors envoyé ni écouté.
    //   send(json)   : état de la séance (JSON de watchState, js/features/watch.js)
    //   onAction(cb) : geste de la montre { type, at, ei?, si?, d? } ; onRequest(cb) : la montre redemande l'état
  //   (écoutés seulement une fois la séance restaurée : watchBoot, js/features/watch.js)
    watch: {
      available: hasWatch,
      send(json) { if (hasWatch) quiet(Watch.send({ state: json })); },
      onAction(cb) {
        if (hasWatch) quiet(Watch.addListener('action', a => { try { cb(a); } catch { /* geste ignoré */ } }));
      },
      onRequest(cb) {
        if (hasWatch) quiet(Watch.addListener('request', () => { try { cb(); } catch { /* rien à renvoyer */ } }));
      },
    },

    // Widget (écran d'accueil, écran verrouillé) : instantané JSON laissé dans le trousseau partagé (js/features/home-widget.js)
    widget: {
      available: hasWidget,
      setSnapshot(json) { if (hasWidget) quiet(Widget.setSnapshot({ snapshot: json })); },
    },

    // Siri et Raccourcis : demande laissée par « Démarrer ma séance » (js/features/siri.js).
    //   takeRequest() : { action, at } une seule fois, puis null ; null aussi hors app ou sans le module
    //   onRequest(cb) : une demande vient d'arriver, app déjà ouverte
    shortcuts: {
      available: hasShortcuts,
      async takeRequest() {
        if (!hasShortcuts) return null;
        try { const r = await Shortcuts.takeRequest(); return r?.action ? { action: String(r.action), at: Number(r.at) } : null; }
        catch { return null; }
      },
      onRequest(cb) {
        if (hasShortcuts) quiet(Shortcuts.addListener('request', () => { try { cb(); } catch { /* app ouverte simplement */ } }));
      },
    },

    // Icône de l'app (icônes alternatives d'iOS). Nom natif d'un jeu d'icônes ; null = icône par défaut.
    // get() : { supported, name } (hors app : { supported: false, name: null }).
    // set(name) : true une fois changée (iOS affiche lui-même une alerte), false sinon ou hors app.
    // Bips joués par iOS (audibles en mode silencieux, par-dessus la musique sans la couper).
    // available : faux dans le navigateur et dans une coquille plus ancienne que le module
    // (une mise à jour à chaud peut arriver avant la nouvelle build) : l'appelant garde alors le Web Audio.
    // canDuck : la coquille sait baisser la musique le temps d'un son (« duck », build 68 et suivantes) ;
    // reconnue à la méthode diagnostics, arrivée avec, dans la liste des méthodes que Capacitor publie
    // pour chaque module natif (Capacitor.PluginHeaders).
    sound: {
      available: isNative && !!cap.isPluginAvailable?.('MdlfSound'),
      canDuck: soundCanDuck,
      canSelfTest: soundCanSelfTest,
      // alert : lu par la build 67 seulement ; duck : musique baissée le temps du son (build 68 et suivantes) ;
      // reset : module remis en état avant le son (canSelfTest) ; sentAt (ms) : la coquille qui a stop retire de
      // l'avance des notes le temps de préparer la session (ignoré avant)
      play(notes, alert = false, duck = false, reset = false, sentAt = Date.now()) {
        if (isNative) quiet(Sound.play(reset && soundCanSelfTest ? { notes, alert, duck, reset: true, sentAt } : { notes, alert, duck, sentAt }));
      },
      // Coupe le son en cours et les notes programmées (minuteur annulé) ; sans stop : une note muette le remplace (.interrupts)
      stop() {
        if (soundHas('stop')) quiet(Sound.stop());
        else if (isNative) quiet(Sound.play({ notes: [{ freq: 440, start: 0, dur: 0.01, vol: 0 }], alert: false, duck: false }));
      },
      // État du module et son journal (build 68 et suivantes) : { journal, category, sessionActive,
      // engineRunning, otherAudioPlaying, ducking, duckOthers } ; null hors app, build ancienne ou échec.
      async diagnostics() {
        if (!soundCanDuck) return null;
        try { return await Sound.diagnostics(); } catch { return null; }
      },
      // Diagnostic complet (SoundPlugin.swift, selfTest) : steps = sons à jouer [{ name, at, notes, duck }].
      // { before, silentMode, silentMs, file, steps, after } ; null hors app, build ancienne ou échec.
      async selfTest(steps) {
        if (!soundCanSelfTest) return null;
        try { return await Sound.selfTest({ steps }); } catch { return null; }
      },
    },

    // Compte MDLF : connexion avec Apple ou Google et session gardée dans le Trousseau (js/data/account.js).
    // Android (AccountPlugin.kt) : même contrat ; Google par Credential Manager, session chiffrée par une clé de
    // l'Android Keystore, pas d'Apple (signIn rejette UNAVAILABLE, credentialState rend 'unknown').
    // available : faux dans le navigateur et dans une coquille plus ancienne que le module (une mise
    // à jour à chaud peut arriver avant la nouvelle build) : la rubrique Compte est alors masquée.
    account: {
      available: isNative && !!cap.isPluginAvailable?.('MdlfAccount'),
      // { identityToken, authorizationCode, user } ; null si l'utilisateur ferme la fenêtre d'Apple.
      // Autre échec : exception avec le message d'iOS.
      async signIn(nonce) {
        try { return await Account.signIn({ nonce }); }
        catch (e) { if (e?.code === 'CANCELED') return null; throw e; }
      },
      // Connexion Google (SDK GoogleSignIn) : { idToken } ; null si la fenêtre est fermée. Autre
      // échec : exception. Le nonce brut part haché vers Google, brut vers Supabase (comme Apple).
      async signInGoogle(nonce) {
        try { return await Account.signInGoogle({ nonce }); }
        catch (e) { if (e?.code === 'CANCELED') return null; throw e; }
      },
      // Bouton Google proposé ? Faux si le client Google n'est pas configuré (GIDClientID absent ou
      // valeur de remplacement dans Info.plist), dans une build sans la méthode, ou hors app.
      async googleAvailable() {
        if (!isNative) return false;
        try { return (await Account.googleStatus())?.available === true; } catch { return false; }
      },
      // 'authorized' | 'revoked' | 'notFound' | 'transferred' | 'unknown' (erreur : 'unknown')
      async credentialState(user) {
        try { return (await Account.credentialState({ user })).state || 'unknown'; } catch { return 'unknown'; }
      },
      // Stockage de la session pour supabase-js (getItem / setItem / removeItem, async). Une erreur de
      // lecture vaut « pas de session » : supabase-js n'attrape pas une exception de son stockage.
      storage: {
        async getItem(key) { try { return (await Account.getItem({ key })).value ?? null; } catch { return null; } },
        async setItem(key, value) { try { await Account.setItem({ key, value }); } catch { /* session gardée en mémoire */ } },
        async removeItem(key) { try { await Account.removeItem({ key }); } catch { /* déjà absente */ } },
      },
    },

    // Abonnements (StoreKit 2, docs/PAYANT_V1.md). L'app ne décide jamais d'un droit d'accès : elle ne
    // fait que transmettre au serveur la transaction signée par Apple (JWS), vérifiée par la fonction
    // Edge verify-purchase. available : faux dans le navigateur et dans une coquille plus ancienne que
    // le module (une mise à jour à chaud peut arriver avant la nouvelle build) : aucun achat proposé,
    // l'écran invite alors à utiliser l'app iPhone. Faux aussi sur Android tant que ANDROID_BILLING_READY l'est.
    store: {
      available: isNative && !!cap.isPluginAvailable?.('MdlfStore') && (!isAndroid || ANDROID_BILLING_READY),
      // Achats prévus sur ce système mais pas encore ouverts (Android avant Google Play Billing côté serveur)
      soon: isAndroid && !ANDROID_BILLING_READY,
      // { products: [{ id, displayName, description, displayPrice, price (nombre), currency,
      // period, introEligible }], missing: [identifiants inconnus d'Apple], canMakePayments }.
      // Le prix AFFICHABLE est `displayPrice` (déjà formaté par Apple dans la monnaie de la
      // boutique) ; `price` est un nombre. Tant que le contrat Paid Apps n'est pas signé, products
      // est VIDE et missing contient les deux identifiants : l'écran le dit, sans prix, sans planter.
      async products() {
        if (!this.available) return { products: [], missing: [], canMakePayments: false };
        try {
          const r = await Store.products();
          return { products: r?.products || [], missing: r?.missing || [],
            canMakePayments: r?.canMakePayments !== false };
        } catch { return { products: [], missing: [], canMakePayments: true }; }
      },
      // Ne rejette jamais sur annulation : { status: 'success' | 'userCancelled' | 'pending' }, avec
      // { jws, transactionId } quand status vaut 'success'. La transaction n'est PAS terminée ici :
      // c'est finish() qui le fait, une fois le serveur d'accord (un achat perdu par le réseau
      // revient au lancement suivant).
      // promo : { offerId, jws } (offre promotionnelle signée par le serveur, build 69+). Offre refusée
      // par Apple (signature, client non éligible) : { status: 'promoRefused' }, rien n'est débité.
      async purchase(productId, appAccountToken = null, promo = null) {
        if (!this.available) return null;
        try {
          return await Store.purchase({ productId, ...(appAccountToken ? { appAccountToken } : {}),
            ...(promo ? { promoOfferId: promo.offerId, promoJws: promo.jws } : {}) });
        } catch (e) { return promo && e?.code === 'PROMO_REFUSED' ? { status: 'promoRefused' } : null; }
      },
      // OBLIGATOIRE après la vérification par le serveur : sans cet appel, Apple réannonce la même
      // transaction à chaque lancement.
      async finish(transactionId) {
        if (!this.available || transactionId == null) return false;
        try { await Store.finish({ transactionId }); return true; } catch { return false; }
      },
      // AppStore.sync() (mot de passe Apple demandé) puis les droits en cours :
      // { synced, cancelled, entitlements: [{ jws, transactionId, productId, … }], unverified }.
      // Le JWS est dans CHAQUE droit, jamais à la racine.
      async restore() {
        if (!this.available) return null;
        try { return await Store.restore(); } catch { return null; }
      },
      // Droits en cours (Transaction.currentEntitlements), sans rien demander à l'utilisateur :
      // { entitlements: [...], unverified }
      async current() {
        if (!this.available) return null;
        try { return await Store.current(); } catch { return null; }
      },
      // { canMakePayments, subscriptionIds }, sans aucun appel réseau. canMakePayments est
      // faux quand les achats sont bloqués (Temps d'écran) : l'écran ne doit rien proposer.
      async status() {
        if (!this.available) return null;
        try { return await Store.status(); } catch { return null; }
      },
      // Ouvre la feuille de codes d'offre d'ABONNEMENT d'Apple (un code cadeau MDLF, lui, se saisit
      // dans l'app). Renvoie { presented: true }, ou { presented: false, cancelled: true } si la
      // fenêtre est fermée : ce n'est PAS un succès. Le code utilisé revient par l'écouteur.
      async redeemCode() {
        if (!this.available) return null;
        try { return await Store.redeemCode(); } catch { return null; }
      },
      // Environnement de l'app selon StoreKit (AppTransaction) : 'production' (App Store), 'sandbox'
      // (TestFlight, ou Xcode avec un compte Sandbox), 'other' ou 'unknown'. null hors app iOS, ou dans
      // une coquille plus ancienne que la méthode (mise à jour à chaud arrivée avant la build). Sert
      // seulement à choisir le lien de l'écran « Mets à jour l'app » : aucune décision d'accès.
      async environment() {
        if (!this.available) return null;
        try { const r = await Store.environment(); return typeof r?.environment === 'string' ? r.environment : null; }
        catch { return null; }
      },
      // Écouteur permanent Transaction.updates : renouvellement, code utilisé, achat sur un autre
      // appareil. Le module émet le même événement sous deux noms ('transaction' et 'change') :
      // on s'abonne à UN SEUL, sinon chaque transaction serait traitée deux fois.
      onTransaction(cb) {
        if (this.available) quiet(Store.addListener('transaction', cb));
      },
    },

    // Coffre à photos (js/data/photo-vault.js) : clé du coffre dans le trousseau iCloud (une par coffre, id),
    // rendue après Face ID ou le code de l'iPhone, et écran de confidentialité. available : faux dans le
    // navigateur et dans une coquille sans le module ; le coffre est alors indisponible.
    vault: {
      available: hasVault,
      // { biometry: 'faceID' | 'touchID' | 'opticID' | 'none', passcode: code de l'iPhone en place } ; en cas
      // d'erreur, passcode vrai : l'ouverture dira elle-même ce qui manque
      async status() {
        if (!hasVault) return { biometry: 'none', passcode: false };
        try { const r = await Vault.status(); return { biometry: r?.biometry || 'none', passcode: r?.passcode !== false }; }
        catch { return { biometry: 'none', passcode: true }; }
      },
      // Création (create) ou ouverture (unlock) : { key } (base64, 32 octets) ; sinon { canceled } (annulé,
      // app quittée), { missing } (pas de clé sur cet iPhone), { nopasscode } (aucun code sur l'iPhone),
      // { failed } (le reste, module absent compris)
      async create(reason, id) { return vaultCall('create', reason, id); },
      async unlock(reason, id) { return vaultCall('unlock', reason, id); },
      // Clé retirée du trousseau, donc de tous les appareils du trousseau iCloud
      async forget(id) { if (hasVault && id) { try { await Vault.forget({ id }); } catch { /* déjà absente */ } } },
      // Écran de confidentialité natif (flou posé par iOS avant la capture du sélecteur d'apps)
      shield(on) { if (hasVault) quiet(Vault.shield({ on: !!on })); },
    },

    // Tranche d'âge partagée par Apple (Declared Age Range, js/data/age-range.js). request() montre la fenêtre
    // d'iOS (iOS 26 et suivants) et répond { status: 'sharing', lowerBound?, upperBound?, communicationLimits }
    // ou { status: 'declined' | 'unavailable' } ; jamais d'exception. available : faux dans le navigateur,
    // sur Android et dans une coquille sans le module.
    ageRange: {
      available: hasAgeRange,
      async request() {
        if (!hasAgeRange) return { status: 'unavailable' };
        try { return (await AgeRange.request()) || { status: 'unavailable' }; } catch { return { status: 'unavailable' }; }
      },
    },

    // Lecteur de code-barres d'un aliment (js/features/food-scan-ui.js) : plein écran natif, caméra arrière.
    // scan() répond { code, type: 'ean13' | 'ean8' | 'upce' }, ou { canceled } (fermé sans lire), { denied }
    // (caméra refusée dans Réglages), { failed } (le reste) ; jamais d'exception. available : faux dans le
    // navigateur, sur Android et dans une coquille sans le module (la saisie du code à la main reste).
    scanner: {
      available: hasScanner,
      async scan() {
        if (!hasScanner) return { failed: true };
        try {
          const r = await Scanner.scan();
          return typeof r?.code === 'string' ? { code: r.code, type: String(r.type || 'ean13') } : { failed: true };
        } catch (e) {
          return e?.code === 'CANCELED' ? { canceled: true } : e?.code === 'DENIED' ? { denied: true } : { failed: true };
        }
      },
      // QR code affiché par coach.mdlf.app (« Relier cet ordinateur », js/features/photo-link-ui.js) : même lecteur
      // plein écran, en mode QR. { code } (texte lu, 512 caractères au plus) ; { outdated } : build d'avant le mode QR
      // (méthode absente, UNIMPLEMENTED) ; { unavailable } hors app ; sinon comme scan().
      async scanQr() {
        if (!hasScanner) return { unavailable: true };
        try {
          const r = await Scanner.scanQr();
          return typeof r?.code === 'string' && r.code.length <= 512 ? { code: r.code } : { failed: true };
        } catch (e) {
          return e?.code === 'CANCELED' ? { canceled: true } : e?.code === 'DENIED' ? { denied: true } : e?.code === 'UNIMPLEMENTED' ? { outdated: true } : { failed: true };
        }
      },
    },
    // Version de l'app installée (CFBundleShortVersionString, ex. « 1.0 ») ; null hors app ou illisible
    async appVersion() {
      if (!isNative) return null;
      try { const v = String((await AppInfo.getInfo()).version || ''); return /^[0-9][0-9.]{0,15}$/.test(v) ? v : null; } catch { return null; }
    },

    // App active ou non (@capacitor/app, appStateChange : false dès le sélecteur d'apps ou le Centre de
    // contrôle, avant l'arrière-plan). Hors app : rien (le navigateur a visibilitychange).
    onActiveChange(cb) {
      if (isNative && AppInfo) quiet(AppInfo.addListener('appStateChange', s => { try { cb(!!s?.isActive); } catch { /* écran redessiné ensuite */ } }));
    },

    appIcon: {
      async get() {
        if (!isNative) return { supported: false, name: null, available: null };
        try {
          const r = await AppIcon.getName();
          // available : jeux d'icônes du paquet (null : coquille d'avant le 25/11, qui ne le dit pas)
          const available = Array.isArray(r?.available) ? r.available.filter(n => typeof n === 'string') : null;
          return { supported: r?.supported !== false, name: r?.name ?? null, available };
        } catch { return { supported: false, name: null, available: null }; }
      },
      async set(name) {
        if (!isNative) return false;
        try { await AppIcon.change({ name: name ?? null }); return true; } catch { return false; }
      },
    },

    // Mises à jour à chaud du contenu web (@capgo/capacitor-updater, mode manuel). Hors app : rien.
    // Numéro de build de l'app installée (CFBundleVersion, ex. 23) ; null hors app ou illisible
    async appBuild() {
      if (!isNative) return null;
      try { return parseInt((await AppInfo.getInfo()).build) || null; } catch { return null; }
    },

    ota: {
      // Confirme que le contenu en place démarre : sans cet appel sous 10 s, retour à la version précédente
      ready() { if (isNative) quiet(Updater.notifyAppReady()); },
      async current() {
        if (!isNative) return null;
        try { return await Updater.current(); } catch { return null; }
      },
      async list() {
        if (!isNative) return [];
        try { return (await Updater.list()).bundles || []; } catch { return []; }
      },
      // sessionKey : seulement pour un paquet signé (docs/BUILD.md, « Signature des mises à jour à chaud »)
      async download({ url, version, checksum, sessionKey }) {
        if (!isNative) return null;
        const opts = sessionKey ? { url, version, checksum, sessionKey } : { url, version, checksum };
        try { return await Updater.download(opts); } catch { return null; }
      },
      // Mise en file : installée quand les conditions de setMultiDelay sont remplies (voir
      // otaDelayConditions dans js/app/live-update.js), jamais pendant qu'on s'en sert
      async applyAtNextLaunch(id, delayConditions) {
        if (!isNative) return false;
        try {
          await Updater.next({ id });
          await Updater.setMultiDelay({ delayConditions });
          return true;
        } catch { return false; }
      },
      // Change les conditions d'une mise à jour déjà en file (début ou fin de séance)
      async setDelay(delayConditions) {
        if (!isNative) return false;
        try { await Updater.setMultiDelay({ delayConditions }); return true; } catch { return false; }
      },
      // Mise à jour en file ? (null sinon)
      async pending() {
        if (!isNative) return null;
        try { return await Updater.getNextBundle(); } catch { return null; }
      },
      // Appliquée tout de suite (l'app se recharge)
      async applyNow(id) {
        if (!isNative) return false;
        try { await Updater.set({ id }); return true; } catch { return false; }
      },
    },

    // Partage d'une image (story de fin de séance) par la feuille de partage d'iOS : Instagram,
    // Messages, Photos… L'image est écrite dans le dossier cache de l'app, puis son URL file://
    // est passée à Share.share({ files }) (capacitorjs.com/docs/apis/share : « Array of file://
    // URLs of the files to be shared » ; Filesystem.writeFile sans encoding attend du base64).
    // Renvoie 'shared', 'handed' (app choisie, voir shareOutcome), 'cancelled' (feuille fermée)
    // ou 'failed' ; hors app : false, sans effet.
    async shareImage(dataUrl, fileName) {
      if (!isNative) return false;
      try {
        const base64 = String(dataUrl).replace(/^data:[^,]*,/, '');
        const { uri } = await Filesystem.writeFile({ path: fileName, data: base64, directory: 'CACHE' });
        await Share.share({ files: [uri] });
        return 'shared';
      } catch (e) {
        return shareOutcome(e);
      }
    },

    // Partage d'un texte (programme envoyé à un ami) par la feuille de partage d'iOS.
    // Mêmes retours que shareImage : 'shared', 'handed', 'cancelled' ou 'failed' ; hors app : false.
    async shareText(text, title) {
      if (!isNative) return false;
      try { await Share.share({ text, title }); return 'shared'; }
      catch (e) { return shareOutcome(e); }
    },

    // Ouvre une adresse https dans Safari, même APRÈS un appel réseau ou une feuille de confirmation.
    // window.open ne convient pas alors : WKWebView ne l'accepte que pendant le geste de l'utilisateur
    // (javaScriptCanOpenWindowsAutomatically, que Capacitor laisse à false sur iOS ; WebKit bloquait aussi
    // window.open dans un fetch().then() lancé par un clic, bug 302803 corrigé fin 2025, l'app vise iOS 16.4).
    // Dans l'app, une navigation de premier niveau vers un autre domaine est annulée par Capacitor et
    // confiée à Safari (WebViewDelegationHandler, decidePolicyFor : UIApplication.shared.open), sans
    // condition de geste : l'app reste sur sa page. Hors app : nouvel onglet. Adresse non https : rien.
    openOutside(url) {
      const u = String(url ?? '');
      if (!/^https:\/\/[^\s]+$/.test(u)) return false;
      if (isNative) window.location.assign(u);
      else window.open(u, '_blank');
      return true;
    },

    // Copie complète, sinon (Android restauré par la sauvegarde Google) la copie filtrée
    async readBackup() {
      if (!isNative) return null;
      const read = async path => {
        try {
          const r = await Filesystem.readFile({ path, directory: BACKUP_DIR, encoding: 'utf8' });
          return typeof r.data === 'string' && r.data.length > 2 ? r.data : null;
        } catch { return null; }
      };
      return (await read(BACKUP_FILE)) || (isAndroid ? await read(GOOGLE_BACKUP_FILE) : null);
    },
  };
})();

// Nom de l'appareil dans les textes : « iPhone » dans l'app iOS et dans Safari d'un iPhone, « iPad » sur un iPad (mode
// coach grand écran, audit m5 du 25/11 : « cet iPhone » lu sur un iPad), « téléphone » ailleurs (app Android, navigateur
// d'un autre téléphone ou d'un ordinateur). Regard neuf du 16/11 : « ton nouvel iPhone » lu sur un Pixel. Les textes
// vrais seulement d'un iPhone (montre, écouteur du haut) gardent « iPhone » en dur.
// Seule règle « est-ce un iPad » de l'app (audit iPad, 26/11) : nom de l'appareil (phoneName), mise en page tablette
// (tabletDevice, js/ui/tablet.js), mode coach grand écran (coachDeskEligible, js/data/coach-desk.js). Un iPhone (Duo
// compris) n'en est jamais un ; un iPad se dit « iPad » (vue web en mode « mobile », MainViewController), ou « Macintosh »
// avec un écran tactile (iPadOS en mode ordinateur).
function isIPad(ua = typeof navigator === 'undefined' ? '' : navigator.userAgent || '',
  touchPoints = typeof navigator === 'undefined' ? 0 : navigator.maxTouchPoints || 0) {
  if (/iPhone|iPod/.test(ua)) return false;
  return /iPad/.test(ua) || (/Macintosh/.test(ua) && touchPoints > 1);
}
// Seule règle « quel système » des textes (panel Android du 26/11) : la variante Android dans l'app Android, sinon
// celle d'iOS (app iOS et navigateur, textes inchangés). Les variantes sont dans js/data/platform-texts.js.
function byPlatform(variants) { return Native.platform === 'android' ? variants.android : variants.ios; }
function phoneName() {
  if (Native.platform === 'ios') return isIPad() ? 'iPad' : 'iPhone';
  if (Native.platform === 'android') return 'téléphone';
  return /iPhone|iPod/.test(navigator.userAgent || '') ? 'iPhone' : /iPad/.test(navigator.userAgent || '') ? 'iPad' : 'téléphone';
}
// Avec l'élision : « cet iPhone » / « cet iPad » / « ce téléphone », « l'iPhone » / « le téléphone »,
// « de l'iPhone » / « du téléphone », « nouvel iPhone » / « nouveau téléphone »
function thisPhone() { return phoneName() === 'téléphone' ? 'ce téléphone' : `cet ${phoneName()}`; }
function ThisPhone() { const t = thisPhone(); return t[0].toUpperCase() + t.slice(1); }
function ThePhone() { const t = thePhone(); return t[0].toUpperCase() + t.slice(1); }
function thePhone() { return phoneName() === 'téléphone' ? 'le téléphone' : `l'${phoneName()}`; }
function ofThePhone() { return phoneName() === 'téléphone' ? 'du téléphone' : `de l'${phoneName()}`; }
function newPhone() { return phoneName() === 'téléphone' ? 'nouveau téléphone' : `nouvel ${phoneName()}`; }
