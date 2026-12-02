import Foundation
import WatchConnectivity
import WatchKit

/// Lien avec l'iPhone (WatchConnectivity) et état affiché par la montre.
///
/// Apple (WatchConnectivity, WCSession) : la session s'active au lancement ; le dernier contexte
/// envoyé par l'iPhone (updateApplicationContext) se relit dans receivedApplicationContext, même s'il
/// est arrivé pendant que l'app était fermée ; sendMessage n'aboutit que si l'iPhone est joignable
/// (isReachable) et réveille alors son app en arrière-plan.
///
/// Un geste n'est envoyé que si l'iPhone est joignable : il porte la série visée et son heure, et
/// l'iPhone ignore un geste périmé. Après un geste, la montre attend le nouvel état de l'iPhone
/// (pending) au lieu de deviner : la séance n'a qu'une vérité, celle de l'iPhone.
@MainActor
final class WatchSessionModel: NSObject, ObservableObject {
    @Published private(set) var state: WatchSessionState?
    @Published private(set) var reachable = false
    /// Geste envoyé, en attente du nouvel état de l'iPhone
    @Published private(set) var pending = false
    /// Dernier envoi refusé (iPhone injoignable)
    @Published private(set) var failed = false

    private var pendingTimeout: Task<Void, Never>?

    override init() {
        super.init()
        #if DEBUG
        // Captures App Store (workflow captures-montre.yml) : état factice, sans iPhone ni WatchConnectivity
        if let demo = Self.demoState() {
            state = demo
            reachable = true
            return
        }
        #endif
        guard WCSession.isSupported() else { return }
        let session = WCSession.default
        session.delegate = self
        session.activate()
    }

    #if DEBUG
    /// `-MDLFWatchDemo serie|repos|accueil` au lancement (xcrun simctl launch … -MDLFWatchDemo serie) :
    /// séance de démonstration (Push, développé couché du compte de démo nina.fit, aucune vraie
    /// donnée) pour photographier la montre sur le simulateur, qui n'a pas d'iPhone apparié.
    private static func demoState() -> WatchSessionState? {
        let args = ProcessInfo.processInfo.arguments
        guard let i = args.firstIndex(of: "-MDLFWatchDemo"), i + 1 < args.count else { return nil }
        var s = WatchSessionState(v: Companion.watchStateVersion, active: true)
        s.title = "Push"
        s.tint = "#FF7A1A"
        s.startedAt = (Date().timeIntervalSince1970 - 25 * 60) * 1000
        s.done = 9
        s.total = 18
        s.cur = .init(ei: 0, si: 2)
        s.exercise = "Développé couché"
        s.setNo = 3
        s.setCount = 4
        s.load = "80 kg × 8"
        s.canValidate = true
        switch args[i + 1] {
        case "serie":
            return s
        case "repos":
            s.done = 8
            s.rest = .init(endTime: (Date().timeIntervalSince1970 + 75) * 1000, total: 90)
            return s
        case "accueil":
            var idle = WatchSessionState.idle
            idle.next = .init(title: "Pull", tint: "#FF7A1A")
            return idle
        default:
            return nil
        }
    }
    #endif

    // MARK: - Gestes

    func validate() {
        guard let ref = state?.cur, state?.canValidate == true else { return }
        send(.validate(ref), haptic: .success)
    }

    func skipRest() { send(.skipRest, haptic: .click) }

    func adjustRest(_ seconds: Int) { send(.restAdjust(seconds), haptic: .click) }

    func requestState() {
        let session = WCSession.default
        guard session.activationState == .activated else { return }
        apply(session.receivedApplicationContext)
        guard session.isReachable else { return }
        session.sendMessage([Companion.Key.request: true], replyHandler: nil, errorHandler: nil)
    }

    private func send(_ action: WatchAction, haptic: WKHapticType) {
        let session = WCSession.default
        guard !pending, session.activationState == .activated, session.isReachable,
              let json = action.json() else {
            failed = true
            WKInterfaceDevice.current().play(.failure)
            return
        }
        failed = false
        pending = true
        WKInterfaceDevice.current().play(haptic)
        session.sendMessage([Companion.Key.action: json], replyHandler: { _ in }, errorHandler: { [weak self] _ in
            Task { @MainActor in self?.endPending(failed: true) }
        })
        // Sans nouvel état sous 5 s (app iPhone suspendue…), le bouton redevient utilisable
        pendingTimeout?.cancel()
        pendingTimeout = Task { [weak self] in
            try? await Task.sleep(nanoseconds: 5_000_000_000)
            guard !Task.isCancelled else { return }
            self?.endPending(failed: true)
        }
    }

    private func endPending(failed: Bool) {
        guard pending else { return }
        pending = false
        self.failed = failed
        pendingTimeout?.cancel()
        if failed { WKInterfaceDevice.current().play(.failure) }
    }

    // MARK: - Réception

    fileprivate func apply(_ payload: [String: Any]) {
        guard let next = WatchSessionState.decode(payload[Companion.Key.state] as? String) else { return }
        // Le repos vient de commencer : un tapotement, comme sur l'iPhone
        if next.rest != nil && state?.rest == nil && state != nil { WKInterfaceDevice.current().play(.start) }
        state = next
        pending = false
        failed = false
        pendingTimeout?.cancel()
    }

    fileprivate func updateReachability(_ value: Bool) { reachable = value }
}

extension WatchSessionModel: WCSessionDelegate {
    nonisolated func session(_ session: WCSession, activationDidCompleteWith activationState: WCSessionActivationState, error: Error?) {
        let context = session.receivedApplicationContext, reachable = session.isReachable
        Task { @MainActor in
            self.updateReachability(reachable)
            self.apply(context)
            self.requestState()
        }
    }

    nonisolated func session(_ session: WCSession, didReceiveApplicationContext applicationContext: [String: Any]) {
        Task { @MainActor in self.apply(applicationContext) }
    }

    nonisolated func session(_ session: WCSession, didReceiveMessage message: [String: Any]) {
        Task { @MainActor in self.apply(message) }
    }

    nonisolated func sessionReachabilityDidChange(_ session: WCSession) {
        let reachable = session.isReachable
        Task { @MainActor in
            self.updateReachability(reachable)
            if reachable { self.requestState() }
        }
    }
}
