import SwiftUI
import WatchKit

/// Écrans de la montre : rien en cours, série à faire, repos. Grandes cibles (un seul geste par
/// bouton), textes courts, couleur de la séance comme accent, fond noir du système.
/// Le compte à rebours est dessiné par le système à partir de l'heure de fin (Text(timerInterval:),
/// ProgressView(timerInterval:)) : rien n'est recalculé chaque seconde.
struct WatchRootView: View {
    @EnvironmentObject private var model: WatchSessionModel
    /// Heure du dernier dessin : avancée à la fin du repos pour revenir à la série sans attendre l'iPhone
    @State private var now = Date()

    var body: some View {
        NavigationStack {
            Group {
                if let state = model.state, state.active {
                    if let rest = state.rest, rest.endDate > now {
                        RestView(state: state, rest: rest)
                    } else {
                        SetView(state: state)
                    }
                } else {
                    IdleView(next: model.state?.next)
                }
            }
            .navigationTitle(model.state?.active == true ? (model.state?.title ?? "Séance") : "MDLF")
        }
        .task(id: model.state?.rest?.endTime) {
            now = Date()
            guard let end = model.state?.rest?.endDate, end > now else { return }
            try? await Task.sleep(nanoseconds: UInt64(end.timeIntervalSinceNow * 1_000_000_000))
            guard !Task.isCancelled else { return }
            now = Date()
            // App ouverte au poignet ; sinon c'est la notification de fin de repos de l'iPhone qui
            // arrive sur la montre (iOS relaie les notifications quand l'iPhone est verrouillé)
            WKInterfaceDevice.current().play(.notification)
        }
    }
}

/// Aucune séance en cours : la séance se démarre sur l'iPhone
private struct IdleView: View {
    let next: WatchSessionState.NextSession?

    /// Centré quand tout tient (cas normal), sinon défilable (40 mm, très grande taille de texte) : jamais coupé
    var body: some View {
        ViewThatFits(in: .vertical) {
            content
            ScrollView { content }
        }
    }

    private var content: some View {
        VStack(spacing: 8) {
            Image(systemName: "figure.strengthtraining.traditional")
                .font(.system(size: 34, weight: .semibold))
                .foregroundStyle(WatchTint.color(next?.tint))
                .accessibilityHidden(true)
            if let next {
                Text("Prochaine séance").font(.footnote).foregroundStyle(.secondary)
                Text(next.title).font(.headline).multilineTextAlignment(.center)
            }
            Text("Démarre ta séance sur l'iPhone")
                .font(.footnote)
                .foregroundStyle(.secondary)
                .multilineTextAlignment(.center)
        }
        .frame(maxWidth: .infinity)
        .accessibilityElement(children: .combine)
    }
}

/// Série en cours : exercice, numéro de série, charge prévue, bouton Valider
private struct SetView: View {
    @EnvironmentObject private var model: WatchSessionModel
    let state: WatchSessionState

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 6) {
                if let exercise = state.exercise, !exercise.isEmpty {
                    Text(exercise)
                        .font(.headline)
                        .lineLimit(3)
                    Text("Série \(state.setNo ?? 1) sur \(state.setCount ?? 1)")
                        .font(.footnote)
                        .foregroundStyle(WatchTint.color(state.tint))
                    if let load = state.load, !load.isEmpty {
                        Text(load)
                            .font(.system(.title3, design: .rounded).weight(.semibold).monospacedDigit())
                    }
                    if state.canValidate == true {
                        Button(action: model.validate) {
                            Label(model.pending ? "Envoi…" : "Valider", systemImage: "checkmark")
                                .frame(maxWidth: .infinity)
                        }
                        .buttonStyle(.borderedProminent)
                        .tint(WatchTint.fill)
                        .disabled(model.pending || !model.reachable)
                        .accessibilityHint("Valide la série avec la charge et les répétitions prévues")
                    } else if let blocked = state.blocked, !blocked.isEmpty {
                        Text(blocked).font(.footnote).foregroundStyle(.secondary)
                    }
                } else {
                    Text("Toutes les séries sont faites").font(.headline)
                    Text("Termine la séance sur l'iPhone").font(.footnote).foregroundStyle(.secondary)
                }
                SetsProgress(done: state.done ?? 0, total: state.total ?? 0)
                ConnectionNote()
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        }
    }
}

/// Repos : compte à rebours dans l'anneau, puis −15 / Passer / +15 sur une seule ligne, le tout sur le
/// premier écran quelle que soit la montre (40 à 49 mm) ; « Ensuite » et l'état de la liaison en dessous,
/// à la Digital Crown. Les tailles partent de la zone sûre (GeometryReader hors du ScrollView : la hauteur
/// visible sous le titre et l'heure), jamais de valeur fixe en points.
private struct RestView: View {
    @EnvironmentObject private var model: WatchSessionModel
    let state: WatchSessionState
    let rest: WatchSessionState.Rest

    var body: some View {
        GeometryReader { geo in
            let m = RestLayout(size: geo.size)
            ScrollView {
                VStack(spacing: m.spacing) {
                    VStack(spacing: m.spacing) {
                        RestRing(rest: rest, tint: WatchTint.color(state.tint), diameter: m.ring)
                        controls(m)
                    }
                    .frame(width: geo.size.width, height: geo.size.height)
                    if let exercise = state.exercise, !exercise.isEmpty {
                        Text("Ensuite : \(exercise) · série \(state.setNo ?? 1)")
                            .font(.footnote)
                            .foregroundStyle(.secondary)
                            .multilineTextAlignment(.center)
                            .frame(maxWidth: .infinity)
                    }
                    ConnectionNote()
                }
            }
        }
    }

    private func controls(_ m: RestLayout) -> some View {
        HStack(spacing: m.spacing) {
            Button { model.adjustRest(-15) } label: { label("−15") }
                .frame(width: m.side)
                .accessibilityLabel("Moins 15 secondes")
            Button(action: model.skipRest) { label("Passer") }
                .buttonStyle(.borderedProminent)
                .tint(WatchTint.fill)
                .accessibilityHint("Arrête le repos")
            Button { model.adjustRest(15) } label: { label("+15") }
                .frame(width: m.side)
                .accessibilityLabel("Plus 15 secondes")
        }
        .frame(height: m.button)
        .font(.body.monospacedDigit())
        .disabled(model.pending || !model.reachable)
    }

    /// Texte d'un bouton : une ligne, réduit plutôt que coupé (grandes tailles de texte, montre de 40 mm)
    private func label(_ text: String) -> some View {
        Text(text)
            .lineLimit(1)
            .minimumScaleFactor(0.6)
            .frame(maxWidth: .infinity, maxHeight: .infinity)
    }
}

/// Mesures de l'écran de repos, proportionnelles à la zone visible (points) : 162 × ~160 sur 40 mm,
/// 208 × ~205 sur 46 mm. Boutons de 34 à 48 points de haut (cible de toucher Apple watchOS), le reste à l'anneau.
struct RestLayout {
    let spacing: CGFloat
    let button: CGFloat
    let side: CGFloat
    let ring: CGFloat

    init(size: CGSize) {
        let w = max(size.width, 1), h = max(size.height, 1)
        spacing = (w * 0.03).rounded()
        button = min(max(h * 0.26, 34), 48).rounded()
        side = (w * 0.25).rounded()
        // Anneau : la hauteur restante sous les boutons, sans dépasser 80 % de la largeur
        ring = max(40, min(h - button - spacing, w * 0.8)).rounded(.down)
    }
}

/// Anneau de repos dessiné à la taille demandée (le ProgressView circulaire de watchOS garde sa petite
/// taille fixe, d'où le chiffre qui débordait), et chiffre qui tient toujours à l'intérieur.
/// L'anneau avance une fois par seconde (TimelineView, ralenti par le système poignet baissé) ; le chiffre
/// est le compte à rebours du système (Text(timerInterval:)).
private struct RestRing: View {
    let rest: WatchSessionState.Rest
    let tint: Color
    let diameter: CGFloat

    var body: some View {
        let line = max(4, (diameter * 0.075).rounded())
        ZStack {
            Circle()
                .stroke(tint.opacity(0.25), lineWidth: line)
            TimelineView(.periodic(from: rest.startDate, by: 1)) { context in
                Circle()
                    .trim(from: 0, to: remaining(at: context.date))
                    .stroke(tint, style: StrokeStyle(lineWidth: line, lineCap: .round))
                    .rotationEffect(.degrees(-90))
                    .animation(.linear(duration: 1), value: remaining(at: context.date))
            }
            Text(timerInterval: rest.interval, countsDown: true)
                .font(.system(size: diameter * 0.27, weight: .semibold, design: .rounded).monospacedDigit())
                .lineLimit(1)
                .minimumScaleFactor(0.5)
                .multilineTextAlignment(.center)
                // Largeur intérieure de l'anneau, avec une marge : « 10:00 » y tient aussi
                .frame(width: (diameter - 2 * line) * 0.82)
        }
        .padding(line / 2)
        .frame(width: diameter, height: diameter)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("Repos restant")
        .accessibilityValue(Text(timerInterval: rest.interval, countsDown: true))
    }

    /// Part du repos qui reste, de 1 à 0
    private func remaining(at date: Date) -> Double {
        let total = rest.endDate.timeIntervalSince(rest.startDate)
        guard total > 0 else { return 0 }
        return min(1, max(0, rest.endDate.timeIntervalSince(date) / total))
    }
}

/// « 5 séries sur 18 »
private struct SetsProgress: View {
    let done: Int
    let total: Int

    var body: some View {
        if total > 0 {
            Text("\(done) séries sur \(total)")
                .font(.footnote)
                .foregroundStyle(.secondary)
        }
    }
}

/// iPhone injoignable ou geste non arrivé : dit, plutôt qu'un bouton qui ne fait rien
private struct ConnectionNote: View {
    @EnvironmentObject private var model: WatchSessionModel

    var body: some View {
        if !model.reachable {
            Label("iPhone hors de portée", systemImage: "iphone.slash")
                .font(.footnote)
                .foregroundStyle(.secondary)
        } else if model.failed {
            Label("Pas arrivé, réessaie", systemImage: "exclamationmark.triangle")
                .font(.footnote)
                .foregroundStyle(WatchTint.brand)   // l'orange de l'app, pas l'orange système
        }
    }
}
