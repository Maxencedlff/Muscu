import UIKit
import Capacitor
import WebKit

/// Contrôleur principal de l'app : la vue web Capacitor, plus les modules natifs propres à l'app
/// (Santé, Apple Music, Live Activity du repos, icône de l'app, copie iCloud, bips, compte, abonnement, notifications push, Apple Watch, widget, Siri, coffre à photos, tranche d'âge, lecteur de code-barres, lecture et dictée d'un programme, vidéo et vocal d'un bilan, écran d'appel d'iOS de la visio), et la caméra et le micro de la vue web réservés à la page de l'app (visio), enregistrés ici car ils ne viennent
/// pas d'un paquet npm. Un module absent de cette liste n'existe pas côté JS.
class MainViewController: CAPBridgeViewController {
    /// iPad (docs/COACH_IPAD.md) : la vue web d'iPadOS se présente par défaut comme Safari sur Mac (« Macintosh »,
    /// mise en page d'ordinateur). Contenu « mobile » : même vue web que sur iPhone, l'app décide seule de sa mise
    /// en page selon la largeur. Posé ici plutôt que dans capacitor.config.json (ios.preferredContentMode) : ce
    /// fichier entre aussi dans l'empreinte Android (scripts/runtime-version.mjs), qui gèlerait ses mises à jour.
    override open func webViewConfiguration(for instanceConfiguration: InstanceConfiguration) -> WKWebViewConfiguration {
        let configuration = super.webViewConfiguration(for: instanceConfiguration)
        configuration.defaultWebpagePreferences.preferredContentMode = .mobile
        configuration.userContentController.addUserScript(Self.localeScript())
        return configuration
    }

    /// Langue de l'app (docs/ANGLAIS.md, js/core/i18n.js) : première langue choisie dans les réglages d'iOS (« en-US »,
    /// « fr-FR »), posée en window.MDLF_LOCALE avant tout script de la page, fenêtre principale seulement. La vue web
    /// peut sinon répondre la langue de localisation de l'app à navigator.language. Valeur passée en JSON (aucune
    /// injection possible), réduite aux caractères d'un code de langue.
    static func localeScript() -> WKUserScript {
        let raw = Locale.preferredLanguages.first ?? "fr-FR"
        let code = String(raw.unicodeScalars.filter { CharacterSet.alphanumerics.contains($0) || $0 == "-" || $0 == "_" }.prefix(35))
        let json = (try? JSONSerialization.data(withJSONObject: [code])).flatMap { String(data: $0, encoding: .utf8) } ?? "[\"fr-FR\"]"
        return WKUserScript(source: "window.MDLF_LOCALE = \(json)[0];", injectionTime: .atDocumentStart, forMainFrameOnly: true)
    }

    override open func capacitorDidLoad() {
        mainFrameOnlyBridge()
        mediaCaptureForAppOnly()
        #if DEBUG
        e2eFixtures()
        #endif
        bridge?.registerPluginInstance(HealthPlugin())
        bridge?.registerPluginInstance(MusicPlugin())
        bridge?.registerPluginInstance(LiveActivityPlugin())
        bridge?.registerPluginInstance(AppIconPlugin())
        bridge?.registerPluginInstance(CloudBackupPlugin())
        bridge?.registerPluginInstance(SoundPlugin())
        bridge?.registerPluginInstance(AccountPlugin())
        // StorePlugin : son load() démarre l'écouteur Transaction.updates, donc dès le lancement
        bridge?.registerPluginInstance(StorePlugin())
        bridge?.registerPluginInstance(PushPlugin())
        bridge?.registerPluginInstance(WatchPlugin())
        bridge?.registerPluginInstance(WidgetPlugin())
        bridge?.registerPluginInstance(ShortcutsPlugin())
        bridge?.registerPluginInstance(VaultPlugin())
        bridge?.registerPluginInstance(AgeRangePlugin())
        bridge?.registerPluginInstance(ScannerPlugin())
        bridge?.registerPluginInstance(PlanReaderPlugin())
        bridge?.registerPluginInstance(PlanDictationPlugin())
        bridge?.registerPluginInstance(CheckinMediaPlugin())
        bridge?.registerPluginInstance(VisioCallPlugin())
    }

    /// Canal natif de Capacitor (« bridge ») réservé à la fenêtre principale (docs/COACH_IPAD.md, audit M1) : Capacitor
    /// n'injecte son JavaScript que dans la fenêtre principale, mais son canal WKScriptMessageHandler reste joignable
    /// depuis tout cadre (window.webkit.messageHandlers.bridge) et WebViewDelegationHandler ne regarde pas d'où vient
    /// le message. Le canal est réenregistré derrière un filtre qui ignore tout message d'un cadre (le mode coach grand
    /// écran est un iframe isolé). Sans toucher au paquet Capacitor : le délégué est créé dans loadView, privé.
    private func mainFrameOnlyBridge() {
        guard let handler = (bridge as? CapacitorBridge)?.webViewDelegationHandler else { return }
        let controller = handler.contentController
        controller.removeScriptMessageHandler(forName: "bridge")
        controller.add(MainFrameOnlyMessageHandler(inner: handler), name: "bridge")
    }
    /// Caméra et micro de la vue web (visio, docs/VISIO.md) : Capacitor accorde d'office toute demande, de toute origine et
    /// de tout cadre (WebViewDelegationHandler, requestMediaCapturePermissionFor → .grant). Ici, seulement la page de
    /// l'app (capacitor://localhost, fenêtre principale) : un cadre (mode coach grand écran) ou une autre origine est
    /// refusé. iOS demande toujours l'accord de la personne la première fois (NSCameraUsageDescription,
    /// NSMicrophoneUsageDescription) ; WebKit n'ajoute pas de seconde invite à chaque lancement. Le délégué de Capacitor
    /// garde tout le reste (alertes, sélecteurs de fichiers…) : MediaCaptureGate ne fait que s'interposer.
    private var mediaGate: MediaCaptureGate?
    private func mediaCaptureForAppOnly() {
        guard let webView = webView, let inner = webView.uiDelegate else { return }
        let gate = MediaCaptureGate(inner: inner)
        mediaGate = gate   // uiDelegate est une référence faible : le contrôleur la garde
        webView.uiDelegate = gate
    }

    #if DEBUG
    /// Test d'interface iPad (ios/UITests, docs/COACH_IPAD.md) : lancée avec « -mdlfE2E 1 », une build Debug injecte les
    /// faux serveurs écrits par tests/ios_e2e_fixtures.py (public/e2e/main.js dans la fenêtre de l'app, frame.js dans
    /// tous les cadres). Absent d'une build Release (#if DEBUG) : une build TestFlight ignore l'argument, et ios.yml
    /// vérifie que public/e2e/ n'est pas dans l'archive.
    private func e2eFixtures() {
        guard UserDefaults.standard.string(forKey: "mdlfE2E") == "1",
              let controller = (bridge as? CapacitorBridge)?.webViewDelegationHandler.contentController else { return }
        for (name, mainFrameOnly) in [("main", true), ("frame", false)] {
            guard let url = Bundle.main.url(forResource: name, withExtension: "js", subdirectory: "public/e2e"),
                  let source = try? String(contentsOf: url, encoding: .utf8) else { continue }
            controller.addUserScript(WKUserScript(source: source, injectionTime: .atDocumentStart, forMainFrameOnly: mainFrameOnly))
        }
    }
    #endif
}

/// Transmet au délégué de Capacitor les seuls messages de la fenêtre principale
final class MainFrameOnlyMessageHandler: NSObject, WKScriptMessageHandler {
    private weak var inner: WKScriptMessageHandler?
    init(inner: WKScriptMessageHandler) { self.inner = inner }
    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        guard message.frameInfo.isMainFrame else {
            #if DEBUG
            // Repère lu par ios.yml dans le journal du simulateur (test d'interface iPad, docs/COACH_IPAD.md)
            NSLog("MDLF cadre : message du canal natif ignoré (fenêtre secondaire)")
            #endif
            return
        }
        inner?.userContentController(userContentController, didReceive: message)
    }
}

/// Délégué de la vue web qui laisse tout à celui de Capacitor, sauf la caméra et le micro : accordés à la seule page de
/// l'app dans la fenêtre principale, refusés partout ailleurs
final class MediaCaptureGate: NSObject, WKUIDelegate {
    private weak var inner: WKUIDelegate?
    init(inner: WKUIDelegate) { self.inner = inner }

    static func allowed(origin: WKSecurityOrigin, mainFrame: Bool) -> Bool {
        mainFrame && origin.protocol == "capacitor" && origin.host == "localhost"
    }

    func webView(_ webView: WKWebView, requestMediaCapturePermissionFor origin: WKSecurityOrigin, initiatedByFrame frame: WKFrameInfo,
                 type: WKMediaCaptureType, decisionHandler: @escaping (WKPermissionDecision) -> Void) {
        decisionHandler(Self.allowed(origin: origin, mainFrame: frame.isMainFrame) ? .grant : .deny)
    }

    // Tout le reste du protocole (optionnel) part chez Capacitor
    override func responds(to aSelector: Selector!) -> Bool {
        super.responds(to: aSelector) || (inner?.responds(to: aSelector) ?? false)
    }
    override func forwardingTarget(for aSelector: Selector!) -> Any? {
        (inner?.responds(to: aSelector) ?? false) ? inner : super.forwardingTarget(for: aSelector)
    }
}
