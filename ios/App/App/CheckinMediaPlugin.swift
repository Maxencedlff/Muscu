import AVFoundation
import Capacitor
import UIKit
import UniformTypeIdentifiers

/// Vidéo et message vocal joints à un bilan pour le coach (docs/BILANS_MEDIA.md). Côté web :
/// Capacitor.registerPlugin('MdlfCheckinMedia') (js/platform/native.js, Native.checkinMedia), appelé par l'écran du
/// bilan ; le chiffrement pour la clé du coach et l'envoi sont en JS (js/data/checkin-media.js), comme les photos de bilan.
///
/// Ce module ne fait que produire un fichier local, petit et sans métadonnées, dans un dossier temporaire à lui
/// (tmp/mdlf-media) : rien n'est écrit dans Photos, rien ne part d'ici. Le JS lit le fichier (convertFileSrc + fetch),
/// le chiffre, l'envoie, puis l'efface (discard). Les fichiers de plus de 24 h sont effacés au lancement.
///
/// Vidéo : sélecteur système UIImagePickerController (hors processus pour la photothèque : aucun accès à la
/// photothèque n'est demandé ; découpe proposée par iOS au-delà de maxSeconds), puis réencodage AVAssetReader →
/// AVAssetWriter : H.264 High, côté long 1280 px au plus, 2 Mbit/s (1 Mbit/s si le fichier dépasse 20 Mo), 30 images/s
/// au plus, son AAC 64 kbit/s mono, aucune piste ni boîte de métadonnées (writer.metadata vide : ni lieu, ni appareil,
/// ni date d'origine).
/// Vocal : AVAudioRecorder, AAC 48 kbit/s mono 22,05 kHz dans un .m4a.
///
/// Méthodes :
///   status()                                   → { camera, microphone } : "authorized" | "denied" | "restricted" | "notDetermined"
///   pickVideo({ source: "camera" | "library", maxSeconds })
///                                              → { path, durationMs, bytes, width, height, mime: "video/mp4" }
///   startVoice({ maxSeconds })                 → { started: true }
///   stopVoice()                                → { path, durationMs, bytes, mime: "audio/mp4" }
///   cancelVoice()                              → {} (fichier effacé)
///   discard({ path })                          → {} (seulement un fichier de tmp/mdlf-media)
/// Événements : "voiceLevel" { level } (0 à 1, 10 par seconde) ; "voiceEnded" { reason: "limit" | "interrupted" } (le
/// JS appelle alors stopVoice pour avoir le fichier).
/// Rejets : CANCELED, DENIED (caméra ou micro refusés), TOO_BIG, BUSY, UNAVAILABLE (pas de caméra), FAILED.
@objc(CheckinMediaPlugin)
public class CheckinMediaPlugin: CAPPlugin, CAPBridgedPlugin, UIImagePickerControllerDelegate, UINavigationControllerDelegate, UIAdaptivePresentationControllerDelegate {
    public let identifier = "CheckinMediaPlugin"
    public let jsName = "MdlfCheckinMedia"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "status", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "pickVideo", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "startVoice", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "stopVoice", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "cancelVoice", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "discard", returnType: CAPPluginReturnPromise),
    ]

    static let maxVideoBytes: Int = 20_000_000
    static let maxVoiceBytes: Int = 2_000_000
    static let longSide: CGFloat = 1280

    /// Dossier des fichiers produits ici, et seulement ici
    static var folder: URL {
        URL(fileURLWithPath: NSTemporaryDirectory(), isDirectory: true).appendingPathComponent("mdlf-media", isDirectory: true)
    }

    // État, lu et écrit sur le fil principal seulement
    private var pickCall: CAPPluginCall?
    private var pickMax: Double = 60
    private var exporting = false
    private var recorder: AVAudioRecorder?
    private var voiceURL: URL?
    private var voiceStarted: Date?
    private var levelTimer: Timer?
    private var limitTimer: Timer?
    private var observers: [NSObjectProtocol] = []
    private var savedAudio: (AVAudioSession.Category, AVAudioSession.Mode, AVAudioSession.CategoryOptions)?

    override public func load() {
        DispatchQueue.global(qos: .utility).async { CheckinMediaPlugin.sweep(olderThan: 24 * 3600) }
    }

    // MARK: - Fichiers

    static func newFile(_ ext: String) throws -> URL {
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        return folder.appendingPathComponent(UUID().uuidString.lowercased()).appendingPathExtension(ext)
    }

    /// Efface les fichiers du dossier plus vieux que la durée donnée (envoi interrompu, app tuée)
    static func sweep(olderThan seconds: TimeInterval) {
        let fm = FileManager.default
        guard let items = try? fm.contentsOfDirectory(at: folder, includingPropertiesForKeys: [.contentModificationDateKey]) else { return }
        let limit = Date().addingTimeInterval(-seconds)
        for url in items {
            let date = (try? url.resourceValues(forKeys: [.contentModificationDateKey]))?.contentModificationDate ?? .distantPast
            if date < limit { try? fm.removeItem(at: url) }
        }
    }

    /// Chemin donné par le JS → fichier de notre dossier, ou nil (chemin standardisé, jamais au-dessus du dossier)
    static func ownFile(_ raw: String?) -> URL? {
        guard var s = raw, !s.isEmpty, !s.contains("..") else { return nil }
        if s.hasPrefix("file://") { s = URL(string: s)?.path ?? "" }
        let url = URL(fileURLWithPath: s).standardizedFileURL.resolvingSymlinksInPath()
        let base = folder.standardizedFileURL.resolvingSymlinksInPath().path + "/"
        guard url.path.hasPrefix(base), url.deletingLastPathComponent().path + "/" == base else { return nil }
        return url
    }

    static func size(_ url: URL) -> Int {
        ((try? FileManager.default.attributesOfItem(atPath: url.path))?[.size] as? NSNumber)?.intValue ?? 0
    }

    @objc func discard(_ call: CAPPluginCall) {
        if let url = CheckinMediaPlugin.ownFile(call.getString("path")) { try? FileManager.default.removeItem(at: url) }
        call.resolve()
    }

    // MARK: - Autorisations

    static func cameraStatus() -> String {
        switch AVCaptureDevice.authorizationStatus(for: .video) {
        case .authorized: return "authorized"
        case .denied: return "denied"
        case .restricted: return "restricted"
        default: return "notDetermined"
        }
    }

    @objc func status(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            call.resolve(["camera": CheckinMediaPlugin.cameraStatus(), "microphone": PlanDictationPlugin.microphoneStatus()])
        }
    }

    // MARK: - Vidéo

    @objc func pickVideo(_ call: CAPPluginCall) {
        let camera = call.getString("source") == "camera"
        let maxSeconds = Double(max(5, min(call.getInt("maxSeconds") ?? 60, 60)))
        DispatchQueue.main.async {
            guard self.pickCall == nil, !self.exporting else { call.reject("Vidéo déjà en cours", "BUSY"); return }
            if camera {
                guard UIImagePickerController.isSourceTypeAvailable(.camera) else { call.reject("Pas de caméra", "UNAVAILABLE"); return }
                switch AVCaptureDevice.authorizationStatus(for: .video) {
                case .authorized:
                    self.presentPicker(call, camera: true, maxSeconds: maxSeconds)
                case .notDetermined:
                    AVCaptureDevice.requestAccess(for: .video) { (ok: Bool) in
                        DispatchQueue.main.async {
                            if ok { self.presentPicker(call, camera: true, maxSeconds: maxSeconds) } else { call.reject("Caméra refusée", "DENIED") }
                        }
                    }
                default:
                    call.reject("Caméra refusée", "DENIED")
                }
            } else {
                self.presentPicker(call, camera: false, maxSeconds: maxSeconds)
            }
        }
    }

    private func presentPicker(_ call: CAPPluginCall, camera: Bool, maxSeconds: Double) {
        guard pickCall == nil, let host = bridge?.viewController else { call.reject("Vidéo déjà en cours", "BUSY"); return }
        let picker = UIImagePickerController()
        picker.sourceType = camera ? .camera : .photoLibrary
        picker.mediaTypes = [UTType.movie.identifier]
        if camera {
            picker.cameraCaptureMode = .video
            picker.cameraDevice = .rear
        }
        picker.videoMaximumDuration = maxSeconds
        picker.videoQuality = .typeHigh
        picker.allowsEditing = true   // découpe d'iOS au-delà de la durée permise
        picker.delegate = self
        pickCall = call
        pickMax = maxSeconds
        var top: UIViewController = host
        while let p = top.presentedViewController { top = p }
        // iPad : la photothèque DOIT être présentée dans une fenêtre surgissante (sinon UIKit lève une exception) ; la
        // caméra en plein écran, comme Apple le recommande (documentation de UIImagePickerController, « On iPad… »)
        if !camera && UIDevice.current.userInterfaceIdiom == .pad {
            picker.modalPresentationStyle = .popover
            if let pop = picker.popoverPresentationController {
                pop.sourceView = top.view
                pop.sourceRect = CGRect(x: top.view.bounds.midX, y: top.view.bounds.midY, width: 1, height: 1)
                pop.permittedArrowDirections = []
            }
        } else {
            picker.modalPresentationStyle = .fullScreen
        }
        // Fenêtre surgissante fermée d'un toucher à côté : le sélecteur n'appelle pas imagePickerControllerDidCancel
        picker.presentationController?.delegate = self
        top.present(picker, animated: true)
    }

    public func presentationControllerDidDismiss(_ presentationController: UIPresentationController) {
        let call = pickCall
        pickCall = nil
        call?.reject("Annulé", "CANCELED")
    }

    public func imagePickerControllerDidCancel(_ picker: UIImagePickerController) {
        picker.dismiss(animated: true)
        let call = pickCall
        pickCall = nil
        call?.reject("Annulé", "CANCELED")
    }

    public func imagePickerController(_ picker: UIImagePickerController, didFinishPickingMediaWithInfo info: [UIImagePickerController.InfoKey: Any]) {
        picker.dismiss(animated: true)
        guard let call = pickCall else { return }
        pickCall = nil
        guard let source = info[.mediaURL] as? URL else { call.reject("Vidéo illisible", "FAILED"); return }
        // Copie dans notre dossier : le fichier du sélecteur peut disparaître dès la fin de cette méthode
        let copy: URL
        do {
            copy = try CheckinMediaPlugin.newFile(source.pathExtension.isEmpty ? "mov" : source.pathExtension)
            try FileManager.default.copyItem(at: source, to: copy)
        } catch {
            call.reject("Vidéo illisible", "FAILED")
            return
        }
        try? FileManager.default.removeItem(at: source)
        exporting = true
        let maxSeconds = pickMax
        DispatchQueue.global(qos: .userInitiated).async {
            let result = CheckinMediaPlugin.transcode(copy, maxSeconds: maxSeconds)
            try? FileManager.default.removeItem(at: copy)
            DispatchQueue.main.async {
                self.exporting = false
                switch result {
                case .success(let payload): call.resolve(payload)
                case .failure(let e): call.reject(e.message, e.code)
                }
            }
        }
    }

    struct MediaError: Error { let code: String; let message: String }

    /// Réencode à 2 Mbit/s, puis à 1 Mbit/s si le fichier dépasse 20 Mo ; sinon TOO_BIG
    static func transcode(_ input: URL, maxSeconds: Double) -> Result<[String: Any], MediaError> {
        for bitrate in [2_000_000, 1_000_000] {
            let out: URL
            do { out = try newFile("mp4") } catch { return .failure(MediaError(code: "FAILED", message: "Dossier indisponible")) }
            switch encode(input, to: out, bitrate: bitrate, maxSeconds: maxSeconds) {
            case .failure(let e):
                try? FileManager.default.removeItem(at: out)
                return .failure(e)
            case .success(var payload):
                let bytes = size(out)
                if bytes > 0 && bytes <= maxVideoBytes {
                    payload["path"] = out.path
                    payload["bytes"] = bytes
                    payload["mime"] = "video/mp4"
                    return .success(payload)
                }
                try? FileManager.default.removeItem(at: out)
            }
        }
        return .failure(MediaError(code: "TOO_BIG", message: "Vidéo trop lourde"))
    }

    /// Une passe AVAssetReader → AVAssetWriter. Rend { durationMs, width, height } (dimensions après rotation).
    static func encode(_ input: URL, to output: URL, bitrate: Int, maxSeconds: Double) -> Result<[String: Any], MediaError> {
        let asset = AVURLAsset(url: input)
        guard let videoTrack = asset.tracks(withMediaType: .video).first else {
            return .failure(MediaError(code: "FAILED", message: "Pas d'image dans cette vidéo"))
        }
        let audioTrack = asset.tracks(withMediaType: .audio).first
        let total = CMTimeGetSeconds(asset.duration)
        guard total.isFinite, total > 0 else { return .failure(MediaError(code: "FAILED", message: "Vidéo illisible")) }
        let seconds = min(total, maxSeconds)
        let range = CMTimeRange(start: .zero, duration: CMTime(seconds: seconds, preferredTimescale: 600))

        // Taille : côté long à 1280 au plus, ratio gardé, dimensions paires (exigées par H.264)
        let natural = videoTrack.naturalSize
        let scale = min(1, longSide / max(natural.width, natural.height, 1))
        let even = { (v: CGFloat) -> Int in max(2, Int((v * scale / 2).rounded()) * 2) }
        let w = even(abs(natural.width)), h = even(abs(natural.height))
        let fps = videoTrack.nominalFrameRate > 0 ? min(30, Double(videoTrack.nominalFrameRate)) : 30

        let reader: AVAssetReader
        let writer: AVAssetWriter
        do {
            reader = try AVAssetReader(asset: asset)
            writer = try AVAssetWriter(outputURL: output, fileType: .mp4)
        } catch {
            return .failure(MediaError(code: "FAILED", message: "Vidéo illisible"))
        }
        reader.timeRange = range
        writer.shouldOptimizeForNetworkUse = true
        writer.metadata = []   // ni lieu, ni appareil, ni date d'origine

        let videoOut = AVAssetReaderTrackOutput(track: videoTrack, outputSettings: [
            kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_420YpCbCr8BiPlanarVideoRange,
        ])
        videoOut.alwaysCopiesSampleData = false
        let videoIn = AVAssetWriterInput(mediaType: .video, outputSettings: [
            AVVideoCodecKey: AVVideoCodecType.h264,
            AVVideoWidthKey: w,
            AVVideoHeightKey: h,
            AVVideoScalingModeKey: AVVideoScalingModeResizeAspectFill,
            AVVideoCompressionPropertiesKey: [
                AVVideoAverageBitRateKey: bitrate,
                AVVideoProfileLevelKey: AVVideoProfileLevelH264HighAutoLevel,
                AVVideoMaxKeyFrameIntervalKey: 60,
                AVVideoExpectedSourceFrameRateKey: Int(fps.rounded()),
                AVVideoAllowFrameReorderingKey: true,
            ] as [String: Any],
        ])
        videoIn.transform = videoTrack.preferredTransform
        videoIn.expectsMediaDataInRealTime = false
        guard reader.canAdd(videoOut), writer.canAdd(videoIn) else { return .failure(MediaError(code: "FAILED", message: "Encodage impossible")) }
        reader.add(videoOut)
        writer.add(videoIn)

        var audioOut: AVAssetReaderTrackOutput?
        var audioIn: AVAssetWriterInput?
        if let track = audioTrack {
            let ro = AVAssetReaderTrackOutput(track: track, outputSettings: [
                AVFormatIDKey: kAudioFormatLinearPCM,
                AVSampleRateKey: 44_100,
                AVNumberOfChannelsKey: 1,
                AVLinearPCMBitDepthKey: 16,
                AVLinearPCMIsFloatKey: false,
                AVLinearPCMIsBigEndianKey: false,
                AVLinearPCMIsNonInterleaved: false,
            ])
            let wi = AVAssetWriterInput(mediaType: .audio, outputSettings: [
                AVFormatIDKey: kAudioFormatMPEG4AAC,
                AVSampleRateKey: 44_100,
                AVNumberOfChannelsKey: 1,
                AVEncoderBitRateKey: 64_000,
            ])
            wi.expectsMediaDataInRealTime = false
            if reader.canAdd(ro), writer.canAdd(wi) {
                reader.add(ro)
                writer.add(wi)
                audioOut = ro
                audioIn = wi
            }
        }

        guard reader.startReading(), writer.startWriting() else { return .failure(MediaError(code: "FAILED", message: "Encodage impossible")) }
        writer.startSession(atSourceTime: range.start)

        // 30 images/s au plus : une image plus proche que 1/30 s de la précédente gardée est sautée
        let minGap = 1.0 / fps - 0.002
        let group = DispatchGroup()
        let videoQueue = DispatchQueue(label: "mdlf.media.video")
        let audioQueue = DispatchQueue(label: "mdlf.media.audio")
        var lastKept = -Double.infinity
        group.enter()
        videoIn.requestMediaDataWhenReady(on: videoQueue) {
            while videoIn.isReadyForMoreMediaData {
                guard let sample = videoOut.copyNextSampleBuffer() else {
                    videoIn.markAsFinished()
                    group.leave()
                    return
                }
                let t = CMTimeGetSeconds(CMSampleBufferGetPresentationTimeStamp(sample))
                if t - lastKept < minGap { continue }
                lastKept = t
                if !videoIn.append(sample) {
                    videoIn.markAsFinished()
                    group.leave()
                    return
                }
            }
        }
        if let ai = audioIn, let ao = audioOut {
            group.enter()
            ai.requestMediaDataWhenReady(on: audioQueue) {
                while ai.isReadyForMoreMediaData {
                    guard let sample = ao.copyNextSampleBuffer(), ai.append(sample) else {
                        ai.markAsFinished()
                        group.leave()
                        return
                    }
                }
            }
        }
        // Écrivain en échec : il ne redemande plus d'images, l'attente est bornée (5 minutes pour 60 s de vidéo)
        if group.wait(timeout: .now() + 300) == .timedOut {
            reader.cancelReading()
            writer.cancelWriting()
            return .failure(MediaError(code: "FAILED", message: "Encodage trop long"))
        }

        if reader.status == .failed || writer.status == .failed {
            reader.cancelReading()
            writer.cancelWriting()
            return .failure(MediaError(code: "FAILED", message: "Encodage impossible"))
        }
        let done = DispatchSemaphore(value: 0)
        writer.finishWriting { done.signal() }
        done.wait()
        guard writer.status == .completed else { return .failure(MediaError(code: "FAILED", message: "Encodage impossible")) }

        // Dimensions affichées : la rotation de la piste échange largeur et hauteur
        let t = videoTrack.preferredTransform
        let rotated = abs(t.b) == 1 && abs(t.c) == 1
        return .success([
            "durationMs": Int((seconds * 1000).rounded()),
            "width": rotated ? h : w,
            "height": rotated ? w : h,
        ])
    }

    // MARK: - Vocal

    @objc func startVoice(_ call: CAPPluginCall) {
        let maxSeconds = Double(max(5, min(call.getInt("maxSeconds") ?? 120, 120)))
        DispatchQueue.main.async {
            guard self.recorder == nil else { call.reject("Enregistrement déjà en cours", "BUSY"); return }
            switch PlanDictationPlugin.microphoneStatus() {
            case "authorized":
                self.beginVoice(call, maxSeconds: maxSeconds)
            case "notDetermined":
                PlanDictationPlugin.requestMicrophone { (ok: Bool) in
                    DispatchQueue.main.async {
                        if ok { self.beginVoice(call, maxSeconds: maxSeconds) } else { call.reject("Micro refusé", "DENIED") }
                    }
                }
            default:
                call.reject("Micro refusé", "DENIED")
            }
        }
    }

    private func beginVoice(_ call: CAPPluginCall, maxSeconds: Double) {
        guard recorder == nil else { call.reject("Enregistrement déjà en cours", "BUSY"); return }
        let session = AVAudioSession.sharedInstance()
        savedAudio = (session.category, session.mode, session.categoryOptions)
        do {
            try session.setCategory(.playAndRecord, mode: .default, options: [.defaultToSpeaker, .allowBluetoothHFP])
            try session.setActive(true, options: .notifyOthersOnDeactivation)
            let url = try CheckinMediaPlugin.newFile("m4a")
            let r = try AVAudioRecorder(url: url, settings: [
                AVFormatIDKey: kAudioFormatMPEG4AAC,
                AVSampleRateKey: 22_050,
                AVNumberOfChannelsKey: 1,
                AVEncoderBitRateKey: 48_000,
                AVEncoderAudioQualityKey: AVAudioQuality.medium.rawValue,
            ])
            r.isMeteringEnabled = true
            guard r.prepareToRecord(), r.record(forDuration: maxSeconds) else {
                try? FileManager.default.removeItem(at: url)
                throw MediaError(code: "FAILED", message: "Micro indisponible")
            }
            recorder = r
            voiceURL = url
            voiceStarted = Date()
        } catch {
            endVoice(keepFile: false)
            call.reject("Micro indisponible", "FAILED")
            return
        }
        levelTimer = Timer.scheduledTimer(withTimeInterval: 0.1, repeats: true) { [weak self] (_: Timer) in
            guard let self = self, let r = self.recorder else { return }
            r.updateMeters()
            // -50 dB (silence) à 0 dB → 0 à 1
            let db = Double(r.averagePower(forChannel: 0))
            self.notifyListeners("voiceLevel", data: ["level": max(0, min(1, (db + 50) / 50))])
        }
        limitTimer = Timer.scheduledTimer(withTimeInterval: maxSeconds, repeats: false) { [weak self] (_: Timer) in
            self?.autoStop("limit")
        }
        let center = NotificationCenter.default
        observers = [
            center.addObserver(forName: AVAudioSession.interruptionNotification, object: session, queue: .main) { [weak self] (note: Notification) in
                let raw = note.userInfo?[AVAudioSessionInterruptionTypeKey] as? UInt
                if raw == AVAudioSession.InterruptionType.began.rawValue { self?.autoStop("interrupted") }
            },
            center.addObserver(forName: UIApplication.didEnterBackgroundNotification, object: nil, queue: .main) { [weak self] (_: Notification) in
                self?.autoStop("interrupted")
            },
        ]
        call.resolve(["started": true])
    }

    /// Arrêt venu d'iOS (durée atteinte, appel, arrière-plan) : le micro se ferme, le fichier reste pour stopVoice
    private func autoStop(_ reason: String) {
        guard let r = recorder, r.isRecording || limitTimer != nil else { return }
        r.stop()
        levelTimer?.invalidate()
        levelTimer = nil
        limitTimer?.invalidate()
        limitTimer = nil
        notifyListeners("voiceEnded", data: ["reason": reason])
    }

    @objc func stopVoice(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            guard let r = self.recorder, let url = self.voiceURL else { call.reject("Aucun enregistrement", "FAILED"); return }
            let elapsed = r.isRecording ? r.currentTime : (self.voiceStarted.map { Date().timeIntervalSince($0) } ?? 0)
            r.stop()
            self.endVoice(keepFile: true)
            // Durée réelle du fichier (l'horloge peut dépasser après un arrêt venu d'iOS)
            let fileSeconds = CMTimeGetSeconds(AVURLAsset(url: url).duration)
            let seconds = fileSeconds.isFinite && fileSeconds > 0 ? fileSeconds : elapsed
            let bytes = CheckinMediaPlugin.size(url)
            guard bytes > 0, seconds > 0 else {
                try? FileManager.default.removeItem(at: url)
                call.reject("Enregistrement vide", "FAILED")
                return
            }
            guard bytes <= CheckinMediaPlugin.maxVoiceBytes else {
                try? FileManager.default.removeItem(at: url)
                call.reject("Message trop long", "TOO_BIG")
                return
            }
            call.resolve(["path": url.path, "durationMs": Int((seconds * 1000).rounded()), "bytes": bytes, "mime": "audio/mp4"])
        }
    }

    @objc func cancelVoice(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            self.recorder?.stop()
            self.endVoice(keepFile: false)
            call.resolve()
        }
    }

    /// Minuteries arrêtées, session audio rendue telle qu'elle était (comme PlanDictationPlugin.teardown)
    private func endVoice(keepFile: Bool) {
        levelTimer?.invalidate()
        levelTimer = nil
        limitTimer?.invalidate()
        limitTimer = nil
        observers.forEach { NotificationCenter.default.removeObserver($0) }
        observers = []
        if !keepFile, let url = voiceURL { try? FileManager.default.removeItem(at: url) }
        recorder = nil
        voiceURL = nil
        voiceStarted = nil
        let session = AVAudioSession.sharedInstance()
        try? session.setActive(false, options: .notifyOthersOnDeactivation)
        if let saved = savedAudio { try? session.setCategory(saved.0, mode: saved.1, options: saved.2) }
        savedAudio = nil
    }
}
