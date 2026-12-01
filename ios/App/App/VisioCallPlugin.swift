import Foundation
import Capacitor
import UIKit
import PushKit
import CallKit
import AVFoundation
import StoreKit
import Security

/// La visio sonne app fermée ou en arrière-plan, comme un vrai appel (docs/VISIO.md, section 5 ter).
/// Côté web : Capacitor.registerPlugin('MdlfVisioCall') (js/platform/native.js, Native.visioCall), appelé par
/// js/data/visio-voip.js et js/features/visio-ui.js.
///
/// - PushKit (PKPushRegistry, type voIP) : un jeton VoIP distinct du jeton des notifications (PushPlugin.swift), envoyé
///   au serveur par le JS (push_voip_register). Le registre est créé dès le lancement (AppDelegate) : iOS lance l'app en
///   arrière-plan pour lui remettre un push VoIP, souvent sans scène ni vue web.
/// - CallKit (CXProvider) : à CHAQUE push VoIP reçu, reportNewIncomingCall tout de suite, avant de rendre la main à
///   PushKit. Apple l'exige depuis iOS 13 (PKPushRegistryDelegate) : sinon iOS tue l'app, puis cesse de lui remettre
///   ses push VoIP. Un push qui ne correspond à aucun appel qui sonne (push « fin », appel déjà fini, contenu illisible)
///   est donc quand même signalé, puis l'appel est fermé aussitôt.
/// - Répondre sur l'écran d'iOS : le serveur est prévenu par l'iPhone lui-même (visio_voip_respond, avec le jeton VoIP et
///   le secret d'appareil gardé dans le trousseau : la vue web peut ne pas tourner), puis le JS ouvre l'écran d'appel de
///   l'app et rejoint (événement « answer », gardé jusqu'à l'abonnement du JS). iOS amène l'app au premier plan pour un
///   appel vidéo (hasVideo), après le déverrouillage.
/// - Refuser : refusé au serveur de la même façon (l'appelant est prévenu par son canal « ça sonne »).
/// - Appel annulé, refusé ou décroché ailleurs : push VoIP « fin », ou le JS qui relit la liste (ended) : l'écran d'iOS se
///   ferme. Sans réponse en 45 s : fermé comme « sans réponse » (même délai que le serveur).
/// - Session audio : activée et rendue par CallKit (didActivate, didDeactivate) ; catégorie playAndRecord en mode
///   videoChat posée au décroché, comme WebKit la veut pour WebRTC dans la vue web. Les bips de l'app (SoundPlugin, qui
///   refixe la session en lecture seule) sont retenus tant qu'un appel est connu ici (holdsAudio), en plus de holdSounds
///   côté JS.
/// - Nom affiché : le pseudo de l'appelant (seul contenu du push avec l'id de l'appel) ; icône de l'app en gabarit
///   (CallKitIcon) ; appels absents de l'historique de Téléphone (includesCallsInRecents = false, vie privée).
/// - Chine continentale : CallKit y est interdit (règle 5.0 d'Apple, MIIT). Magasin chinois (Storefront.countryCode
///   == "CHN", gardé pour le lancement suivant) : aucun registre PushKit, status() rend { available: false, reason:
///   "region" }, le JS retire le jeton. L'app doit en plus être retirée de la Chine dans App Store Connect.
@objc(VisioCallPlugin)
public final class VisioCallPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "VisioCallPlugin"
    public let jsName = "MdlfVisioCall"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "status", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "register", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "answer", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "ended", returnType: CAPPluginReturnPromise),
    ]

    override public func load() {
        VisioCallCenter.shared.start()
        // Gestes de l'écran d'iOS arrivés avant le chargement de la vue web, puis ceux qui suivent. retainUntilConsumed :
        // remis au JS à son addListener (lancement par le décroché).
        VisioCallCenter.shared.attach { [weak self] (event: [String: Any]) -> Void in
            DispatchQueue.main.async { self?.notifyListeners("call", data: event, retainUntilConsumed: true) }
        }
    }

    /// { available } ; { available: false, reason: "region" } dans le magasin chinois
    @objc func status(_ call: CAPPluginCall) {
        DispatchQueue.main.async { () -> Void in
            if VisioCallCenter.shared.allowed { call.resolve(["available": true]) }
            else { call.resolve(["available": false, "reason": "region"]) }
        }
    }

    /// { url, key } : serveur et clé publique, gardés pour Refuser et Répondre sans vue web. Rend { token, environment,
    /// secret } : jeton VoIP (hexadécimal), environnement APNs de la build, secret d'appareil (64 caractères hexadécimaux,
    /// tiré une fois et gardé dans le trousseau de cet iPhone).
    @objc func register(_ call: CAPPluginCall) {
        guard let url = call.getString("url"), let key = call.getString("key"),
              VisioCallCenter.validServer(url: url, key: key) else {
            call.reject("Serveur invalide", "INVALID"); return
        }
        DispatchQueue.main.async { () -> Void in
            let center: VisioCallCenter = VisioCallCenter.shared
            guard center.allowed else { call.reject("CallKit indisponible dans cette région", "REGION"); return }
            center.saveServer(url: url, key: key)
            guard let secret = VisioDeviceSecret.load() else { call.reject("Trousseau indisponible", "KEYCHAIN"); return }
            center.voipToken(timeout: 15) { (token: String?) -> Void in
                guard let token = token else { call.reject("Jeton VoIP indisponible", "TOKEN"); return }
                call.resolve(["token": token, "environment": VisioCallCenter.environment, "secret": secret])
            }
        }
    }

    /// L'app a décroché elle-même (écran de l'app) un appel que l'écran d'iOS fait sonner : il passe en cours
    @objc func answer(_ call: CAPPluginCall) {
        guard let id = call.getString("call").flatMap({ (s: String) -> UUID? in UUID(uuidString: s) }) else {
            call.reject("Appel invalide"); return
        }
        DispatchQueue.main.async { () -> Void in VisioCallCenter.shared.answerFromApp(id) }
        call.resolve()
    }

    /// Appel fini ici ou ailleurs : l'écran d'iOS se ferme sans rien renvoyer au serveur
    @objc func ended(_ call: CAPPluginCall) {
        guard let id = call.getString("call").flatMap({ (s: String) -> UUID? in UUID(uuidString: s) }) else {
            call.reject("Appel invalide"); return
        }
        let reason: String = call.getString("reason") ?? "ended"
        DispatchQueue.main.async { () -> Void in VisioCallCenter.shared.endFromApp(id, reason: reason) }
        call.resolve()
    }
}

/// PushKit et CallKit de l'app, uniques (créés au lancement par AppDelegate, puis repris par le module). Tout se passe
/// sur le fil principal (registre et fournisseur y livrent leurs messages) ; seul holdsAudio est lu d'ailleurs.
final class VisioCallCenter: NSObject, PKPushRegistryDelegate, CXProviderDelegate {
    static let shared = VisioCallCenter()

    /// Environnement APNs de cette build, comme PushPlugin : Debug → sandbox ; Release (TestFlight, App Store) → production
    static var environment: String {
        #if DEBUG
        return "sandbox"
        #else
        return "production"
        #endif
    }

    private static let ringSeconds: TimeInterval = 45   // même sonnerie que le serveur (private.visio_state)
    private static let regionKey = "mdlfVisioStorefront"
    private static let serverKey = "mdlfVisioServer"

    private struct Call {
        var answered: Bool = false
        var byApp: Bool = false          // décroché par l'écran de l'app : rien à renvoyer au serveur ni au JS
        var timeout: DispatchWorkItem?
    }

    private var started = false
    private var registry: PKPushRegistry?
    private var provider: CXProvider?
    private let controller = CXCallController()
    private var calls: [UUID: Call] = [:]
    private var recentlyEnded: [UUID: Date] = [:]
    private var token: String?
    private var tokenWaiters: [(String?) -> Void] = []
    private var sink: (([String: Any]) -> Void)?
    private var pending: [[String: Any]] = []

    private let lock = NSLock()
    private var busy = false
    /// Un appel sonne ou est en cours sur l'écran d'iOS : les bips de l'app ne touchent pas à la session audio
    var holdsAudio: Bool {
        lock.lock(); defer { lock.unlock() }
        return busy
    }
    private func callsChanged() {
        lock.lock(); busy = !calls.isEmpty; lock.unlock()
    }

    // ── Région (Chine continentale : pas de CallKit) ─────────────────────────────────

    /// Faux dans le magasin chinois (dernier relevé, gardé d'un lancement à l'autre)
    var allowed: Bool { UserDefaults.standard.string(forKey: Self.regionKey) != "CHN" }

    private func refreshRegion() {
        Task { () -> Void in
            guard let front: Storefront = await Storefront.current else { return }
            let code: String = front.countryCode
            await MainActor.run { () -> Void in
                UserDefaults.standard.set(code, forKey: Self.regionKey)
                if code == "CHN" { self.disable() }
            }
        }
    }

    /// Magasin chinois découvert après le lancement : plus aucun push VoIP, appels en cours fermés
    private func disable() {
        registry?.desiredPushTypes = []
        registry = nil
        token = nil
        flushToken(nil)
        for id in Array(calls.keys) { endFromApp(id, reason: "failed") }
    }

    // ── Démarrage ────────────────────────────────────────────────────────────────────

    /// Idempotent : appelé par AppDelegate (lancement par un push VoIP) et par le module
    func start() {
        guard Thread.isMainThread else { DispatchQueue.main.async { () -> Void in self.start() }; return }
        guard !started else { return }
        started = true
        refreshRegion()
        guard allowed else { return }
        let config = CXProviderConfiguration()
        config.supportsVideo = true
        config.maximumCallGroups = 1
        config.maximumCallsPerCallGroup = 1
        config.supportedHandleTypes = [.generic]
        config.includesCallsInRecents = false
        if let icon: UIImage = UIImage(named: "CallKitIcon") { config.iconTemplateImageData = icon.pngData() }
        let provider = CXProvider(configuration: config)
        provider.setDelegate(self, queue: nil)   // nil : fil principal
        self.provider = provider
        let registry = PKPushRegistry(queue: .main)
        registry.delegate = self
        registry.desiredPushTypes = [.voIP]
        self.registry = registry
    }

    func attach(_ sink: @escaping ([String: Any]) -> Void) {
        DispatchQueue.main.async { () -> Void in
            self.sink = sink
            let queued = self.pending
            self.pending.removeAll()
            for event in queued { sink(event) }
        }
    }

    private func emit(_ event: [String: Any]) {
        if let sink = sink { sink(event) } else { pending = Array((pending + [event]).suffix(10)) }
    }

    // ── Serveur (Refuser, Répondre sans vue web) ─────────────────────────────────────

    static func validServer(url: String, key: String) -> Bool {
        url.hasPrefix("https://") && url.count <= 200 && URL(string: url) != nil
            && !key.isEmpty && key.count <= 200 && key.allSatisfy { (c: Character) -> Bool in c.isASCII && !c.isWhitespace }
    }

    func saveServer(url: String, key: String) {
        UserDefaults.standard.set(["url": url, "key": key], forKey: Self.serverKey)
    }

    /// visio_voip_respond : jeton VoIP + secret d'appareil, sans session ; un nouvel essai 2 s plus tard si le réseau
    /// manque. L'app peut être en arrière-plan : tâche de fond demandée le temps de la requête.
    private func respond(_ id: UUID, accept: Bool, attempt: Int = 0) {
        guard let server = UserDefaults.standard.dictionary(forKey: Self.serverKey) as? [String: String],
              let base = server["url"], let key = server["key"],
              let token = token ?? registry?.pushToken(for: .voIP).map({ (d: Data) -> String in Self.hex(d) }),
              let secret = VisioDeviceSecret.load(),
              let url = URL(string: base + "/rest/v1/rpc/visio_voip_respond") else { return }
        var req = URLRequest(url: url, timeoutInterval: 10)
        req.httpMethod = "POST"
        req.setValue(key, forHTTPHeaderField: "apikey")
        req.setValue("application/json", forHTTPHeaderField: "Content-Type")
        let body: [String: Any] = ["token": token, "secret": secret, "call": id.uuidString.lowercased(), "accept": accept]
        req.httpBody = try? JSONSerialization.data(withJSONObject: body)
        let task = VisioBackgroundTask(name: "visio-voip-respond")
        URLSession.shared.dataTask(with: req) { [weak self] (_: Data?, response: URLResponse?, error: Error?) -> Void in
            // Réseau absent ou serveur en panne (5xx) : un nouvel essai ; refus (4xx : appel déjà fini) : rien
            let status: Int = (response as? HTTPURLResponse)?.statusCode ?? 0
            let again: Bool = (error != nil || status >= 500) && attempt == 0
            DispatchQueue.main.async { () -> Void in
                if again {
                    DispatchQueue.main.asyncAfter(deadline: .now() + 2) { () -> Void in self?.respond(id, accept: accept, attempt: 1) }
                }
                task.end()
            }
        }.resume()
    }

    // ── PushKit ──────────────────────────────────────────────────────────────────────

    /// Jeton VoIP (hexadécimal), tout de suite s'il est connu, sinon dès qu'iOS le donne (nil après timeout secondes)
    func voipToken(timeout: TimeInterval, _ done: @escaping (String?) -> Void) {
        if let token = token { done(token); return }
        if let data = registry?.pushToken(for: .voIP) {
            let hex: String = Self.hex(data)
            token = hex
            done(hex); return
        }
        guard registry != nil else { done(nil); return }
        tokenWaiters.append(done)
        DispatchQueue.main.asyncAfter(deadline: .now() + timeout) { [weak self] () -> Void in
            guard let self = self, !self.tokenWaiters.isEmpty, self.token == nil else { return }
            self.flushToken(nil)
        }
    }

    private func flushToken(_ value: String?) {
        let waiters = tokenWaiters
        tokenWaiters.removeAll()
        for w in waiters { w(value) }
    }

    private static func hex(_ data: Data) -> String { data.map { (b: UInt8) -> String in String(format: "%02x", b) }.joined() }

    func pushRegistry(_ registry: PKPushRegistry, didUpdate pushCredentials: PKPushCredentials, for type: PKPushType) {
        guard type == .voIP else { return }
        let hex: String = Self.hex(pushCredentials.token)
        token = hex
        flushToken(hex)
    }

    func pushRegistry(_ registry: PKPushRegistry, didInvalidatePushTokenFor type: PKPushType) {
        if type == .voIP { token = nil }
    }

    /// Contenu posé par push-send (clé « mdlf_voip ») : { kind: "ring", call, name } ou { kind: "end", call, reason }
    func pushRegistry(_ registry: PKPushRegistry, didReceiveIncomingPushWith payload: PKPushPayload, for type: PKPushType,
                      completion: @escaping () -> Void) {
        guard type == .voIP else { completion(); return }
        // Magasin chinois : jamais CallKit (le jeton est retiré ; un push en vol est ignoré)
        guard allowed, provider != nil else { completion(); return }
        let info = payload.dictionaryPayload["mdlf_voip"] as? [String: Any] ?? [:]
        let kind = info["kind"] as? String
        let id: UUID? = (info["call"] as? String).flatMap { (s: String) -> UUID? in UUID(uuidString: s) }
        if kind == "ring", let id = id {
            ring(id, name: Self.cleanName(info["name"]), completion: completion)
        } else if kind == "end", let id = id {
            remoteEnd(id, reason: info["reason"] as? String ?? "ended", completion: completion)
        } else {
            reportAndClose(UUID(), completion: completion)
        }
    }

    /// Pseudo affiché : une ligne, 40 caractères au plus, « MDLF Training » sinon
    private static func cleanName(_ raw: Any?) -> String {
        let s: String = (raw as? String ?? "").unicodeScalars
            .filter { (u: Unicode.Scalar) -> Bool in u.value >= 32 && u.value != 127 }
            .map { (u: Unicode.Scalar) -> String in String(u) }.joined()
            .trimmingCharacters(in: .whitespaces)
        let cut = String(s.prefix(40)).trimmingCharacters(in: .whitespaces)
        return cut.isEmpty ? "MDLF Training" : cut
    }

    private func update(name: String) -> CXCallUpdate {
        let u = CXCallUpdate()
        u.remoteHandle = CXHandle(type: .generic, value: name)
        u.localizedCallerName = name
        u.hasVideo = true
        u.supportsHolding = false
        u.supportsGrouping = false
        u.supportsUngrouping = false
        u.supportsDTMF = false
        return u
    }

    private func ring(_ id: UUID, name: String, completion: @escaping () -> Void) {
        pruneEnded()
        // Appel déjà fini ici (raccroché, refusé, décroché dans l'app) : signalé puis fermé (règle d'iOS)
        if recentlyEnded[id] != nil && calls[id] == nil { reportAndClose(id, completion: completion); return }
        provider?.reportNewIncomingCall(with: id, update: update(name: name)) { [weak self] (error: Error?) -> Void in
            DispatchQueue.main.async { () -> Void in
                defer { completion() }
                guard let self = self else { return }
                // Déjà connu (le même ring reçu deux fois) : rien de plus. Ne pas déranger, appel bloqué : iOS ne sonne pas.
                guard error == nil, self.calls[id] == nil else { return }
                var call = Call()
                let timeout = DispatchWorkItem { [weak self] () -> Void in self?.unanswered(id) }
                call.timeout = timeout
                self.calls[id] = call
                self.callsChanged()
                DispatchQueue.main.asyncAfter(deadline: .now() + Self.ringSeconds, execute: timeout)
                self.emit(["type": "incoming", "call": id.uuidString.lowercased()])
            }
        }
    }

    /// Push « fin » : l'écran d'iOS se ferme si l'appel sonne encore ici ; décroché ici, il continue. Toujours signalé à
    /// CallKit avant de rendre la main (un appel déjà connu répond callUUIDAlreadyExists : la règle d'iOS est tenue).
    private func remoteEnd(_ id: UUID, reason: String, completion: @escaping () -> Void) {
        guard let call = calls[id] else { reportAndClose(id, completion: completion); return }
        provider?.reportNewIncomingCall(with: id, update: update(name: "MDLF Training")) { [weak self] (_: Error?) -> Void in
            DispatchQueue.main.async { () -> Void in
                defer { completion() }
                guard let self = self, !call.answered, self.calls[id] != nil else { return }
                let why: CXCallEndedReason = reason == "answered" ? .answeredElsewhere : reason == "declined" ? .declinedElsewhere : .remoteEnded
                self.close(id, reason: why)
                self.emit(["type": "end", "call": id.uuidString.lowercased(), "reason": "remote"])
            }
        }
    }

    /// Push sans appel qui sonne ici (push « fin » d'un appel inconnu ou déjà terminé localement, appel déjà fini, contenu
    /// illisible) : iOS exige quand même un reportNewIncomingCall avant de rendre la main à PushKit. Façon la plus
    /// discrète qu'iOS accepte (audit RSSI du 01/12/2026, M2) : un appel neuf (UUID tiré ici, jamais celui d'un appel
    /// terminé, que CallKit pourrait rouvrir), audio seul, fermé DANS le rappel de reportNewIncomingCall, sans repasser
    /// par le fil principal : iOS le retire avant de dessiner l'écran d'appel. Aucun événement n'est envoyé au JS. Le
    /// serveur évite déjà ce cas (end vers les seuls iPhones qui ont reçu le ring, sauf celui qui a répondu).
    private func reportAndClose(_ known: UUID, completion: @escaping () -> Void) {
        let silent = UUID()
        let u = CXCallUpdate()
        u.localizedCallerName = "MDLF Training"
        u.hasVideo = false
        u.supportsHolding = false
        u.supportsGrouping = false
        u.supportsUngrouping = false
        u.supportsDTMF = false
        guard let provider = provider else { completion(); return }
        provider.reportNewIncomingCall(with: silent, update: u) { [weak self] (error: Error?) -> Void in
            if error == nil { provider.reportCall(with: silent, endedAt: nil, reason: .remoteEnded) }
            DispatchQueue.main.async { () -> Void in
                self?.recentlyEnded[known] = Date()
                completion()
            }
        }
    }

    private func unanswered(_ id: UUID) {
        guard let call = calls[id], !call.answered else { return }
        close(id, reason: .unanswered)
        emit(["type": "end", "call": id.uuidString.lowercased(), "reason": "unanswered"])
    }

    /// Ferme l'écran d'iOS (sans action de l'utilisateur : rien n'est renvoyé au serveur)
    private func close(_ id: UUID, reason: CXCallEndedReason) {
        calls[id]?.timeout?.cancel()
        calls[id] = nil
        recentlyEnded[id] = Date()
        callsChanged()
        provider?.reportCall(with: id, endedAt: nil, reason: reason)
    }

    private func pruneEnded() {
        let limit = Date().addingTimeInterval(-120)
        recentlyEnded = recentlyEnded.filter { (entry: (key: UUID, value: Date)) -> Bool in entry.value > limit }
    }

    // ── Depuis l'app (JS) ────────────────────────────────────────────────────────────

    func answerFromApp(_ id: UUID) {
        guard var call = calls[id], !call.answered else { return }
        call.byApp = true
        calls[id] = call
        controller.request(CXTransaction(action: CXAnswerCallAction(call: id))) { (_: Error?) -> Void in }
    }

    func endFromApp(_ id: UUID, reason: String) {
        guard calls[id] != nil else { return }
        let why: CXCallEndedReason
        switch reason {
        case "answeredElsewhere": why = .answeredElsewhere
        case "declinedElsewhere": why = .declinedElsewhere
        case "failed": why = .failed
        default: why = .remoteEnded
        }
        close(id, reason: why)
    }

    // ── CallKit ──────────────────────────────────────────────────────────────────────

    func providerDidReset(_ provider: CXProvider) {
        for call in calls.values { call.timeout?.cancel() }
        calls.removeAll()
        callsChanged()
        emit(["type": "reset"])
    }

    /// Répondre : session audio prête pour l'appel vidéo (CallKit l'active ensuite : didActivate), serveur prévenu par
    /// l'iPhone (vue web peut-être pas prête), puis le JS rejoint
    func provider(_ provider: CXProvider, perform action: CXAnswerCallAction) {
        guard var call = calls[action.callUUID] else { action.fail(); return }
        call.timeout?.cancel()
        call.timeout = nil
        call.answered = true
        calls[action.callUUID] = call
        let session: AVAudioSession = AVAudioSession.sharedInstance()
        do {
            try session.setCategory(.playAndRecord, mode: .videoChat, options: [.defaultToSpeaker, .allowBluetooth, .allowBluetoothA2DP])
        } catch {
            NSLog("MDLF visio : catégorie audio refusée (%@)", error.localizedDescription)
        }
        if !call.byApp {
            respond(action.callUUID, accept: true)
            emit(["type": "answer", "call": action.callUUID.uuidString.lowercased()])
        }
        action.fulfill()
    }

    /// Refuser (appel qui sonne) ou Raccrocher (appel décroché) sur l'écran d'iOS
    func provider(_ provider: CXProvider, perform action: CXEndCallAction) {
        let id: UUID = action.callUUID
        guard let call = calls[id] else { action.fulfill(); return }
        call.timeout?.cancel()
        calls[id] = nil
        recentlyEnded[id] = Date()
        callsChanged()
        if !call.answered { respond(id, accept: false) }
        emit(["type": "end", "call": id.uuidString.lowercased(), "reason": call.answered ? "hangup" : "declined"])
        action.fulfill()
    }

    func provider(_ provider: CXProvider, perform action: CXSetMutedCallAction) {
        emit(["type": "mute", "call": action.callUUID.uuidString.lowercased(), "muted": action.isMuted])
        action.fulfill()
    }

    func provider(_ provider: CXProvider, perform action: CXSetHeldCallAction) {
        action.fail()   // supportsHolding = false
    }

    func provider(_ provider: CXProvider, timedOutPerforming action: CXAction) {
        action.fulfill()
    }

    func provider(_ provider: CXProvider, didActivate audioSession: AVAudioSession) {
        emit(["type": "audio", "active": true])
    }

    func provider(_ provider: CXProvider, didDeactivate audioSession: AVAudioSession) {
        emit(["type": "audio", "active": false])
    }
}

/// Tâche de fond le temps d'une requête (l'app peut avoir été lancée en arrière-plan par le push), rendue une fois
final class VisioBackgroundTask {
    private var id: UIBackgroundTaskIdentifier = .invalid
    init(name: String) {
        id = UIApplication.shared.beginBackgroundTask(withName: name) { [weak self] () -> Void in self?.end() }
    }
    func end() {
        guard id != .invalid else { return }
        UIApplication.shared.endBackgroundTask(id)
        id = .invalid
    }
}

/// Secret d'appareil de la visio : 32 octets tirés une fois (SecRandomCopyBytes), gardés dans le trousseau de cet
/// iPhone (jamais synchronisé, lisible après le premier déverrouillage : un appel peut arriver écran verrouillé).
/// Le serveur n'en garde que l'empreinte SHA-256 (push_voip_devices.secret_hash).
enum VisioDeviceSecret {
    private static let service = "com.mdlf.training.visio"
    private static let account = "voip-device-secret"

    private static var query: [String: Any] {
        [kSecClass as String: kSecClassGenericPassword,
         kSecAttrService as String: service,
         kSecAttrAccount as String: account]
    }

    /// Le secret (64 caractères hexadécimaux), créé au premier appel ; nil si le trousseau refuse
    static func load() -> String? {
        var q: [String: Any] = query
        q[kSecReturnData as String] = true
        q[kSecMatchLimit as String] = kSecMatchLimitOne
        var out: CFTypeRef?
        if SecItemCopyMatching(q as CFDictionary, &out) == errSecSuccess, let data = out as? Data,
           let s = String(data: data, encoding: .utf8), s.count == 64 {
            return s
        }
        var bytes = [UInt8](repeating: 0, count: 32)
        guard SecRandomCopyBytes(kSecRandomDefault, bytes.count, &bytes) == errSecSuccess else { return nil }
        let secret: String = bytes.map { (b: UInt8) -> String in String(format: "%02x", b) }.joined()
        var add: [String: Any] = query
        add[kSecValueData as String] = Data(secret.utf8)
        add[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
        SecItemDelete(query as CFDictionary)
        return SecItemAdd(add as CFDictionary, nil) == errSecSuccess ? secret : nil
    }
}
