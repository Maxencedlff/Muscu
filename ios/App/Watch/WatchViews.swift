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
            .navigationTitle(model.state?.active == true ? (model.state?.title ?? L("Séance", "Workout")) : "MDLF")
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
                Text(L("Prochaine séance", "Next workout")).font(.footnote).foregroundStyle(.secondary)
                Text(next.title).font(.headline).multilineTextAlignment(.center)
            }
            Text(L("Démarre ta séance sur l'iPhone", "Start your workout on your iPhone"))
                .font(.footnote)
                .foregroundStyle(.secondary)
                .multilineTextAlignment(.center)
        }
        .padding(.horizontal, 6)
        .frame(maxWidth: .infinity)
        .accessibilityElement(children: .combine)
    }
}

/// Série en cours : exercice, numéro de série, charge prévue, bouton Valider
private struct SetView: View {
    @EnvironmentObject private var model: WatchSessionModel
    let state: WatchSessionState

    /// Largeur imposée à celle de l'écran : sinon le ScrollView de watchOS 26 garde une marge à droite
    /// (bouton Valider décentré)
    var body: some View {
        GeometryReader { geo in
            ScrollView {
                content.frame(width: geo.size.width, alignment: .leading)
            }
        }
    }

    private var content: some View {
        VStack(alignment: .leading, spacing: 6) {
            if let exercise = state.exercise, !exercise.isEmpty {
                Text(exercise)
                    .font(.headline)
                    .lineLimit(3)
                Text(L("Série \(state.setNo ?? 1) sur \(state.setCount ?? 1)", "Set \(state.setNo ?? 1) of \(state.setCount ?? 1)"))
                    .font(.footnote)
                    .foregroundStyle(WatchTint.color(state.tint))
                if let load = state.load, !load.isEmpty {
                    Text(load)
                        .font(.system(.title3, design: .rounded).weight(.semibold).monospacedDigit())
                }
                if state.canValidate == true {
                    // Icône et texte à la main plutôt qu'un Label, et largeur pleine sur le bouton lui-même :
                    // le Label gardait le bouton à ~85 % de la largeur sur watchOS 26 (décentré)
                    Button(action: model.validate) {
                        HStack(spacing: 6) {
                            Image(systemName: "checkmark").accessibilityHidden(true)
                            Text(model.pending ? L("Envoi…", "Sending…") : L("Valider", "Log set")).lineLimit(1).minimumScaleFactor(0.7)
                        }
                        .frame(maxWidth: .infinity)
                    }
                    .frame(maxWidth: .infinity)
                    .buttonStyle(.borderedProminent)
                    .tint(WatchTint.fill)
                    .disabled(model.pending || !model.reachable)
                    .accessibilityHint(L("Valide la série avec la charge et les répétitions prévues", "Logs the set with the planned weight and reps"))
                } else if let blocked = state.blocked, !blocked.isEmpty {
                    Text(blocked).font(.footnote).foregroundStyle(.secondary)
                }
            } else {
                Text(L("Toutes les séries sont faites", "All sets done")).font(.headline)
                Text(L("Termine la séance sur l'iPhone", "Finish the workout on your iPhone")).font(.footnote).foregroundStyle(.secondary)
            }
            SetsProgress(done: state.done ?? 0, total: state.total ?? 0)
            ConnectionNote()
        }
        .padding(.horizontal, 2)
    }
}

/// Repos : compte à rebours dans l'anneau, −15 / Passer / +15 sur une ligne, puis une ligne « Ensuite »
/// (ou l'état de la liaison), le tout sur un seul écran fixe quelle que soit la montre (40 à 49 mm) : rien à
/// faire défiler, rien qui dépasse. Les tailles partent de la zone visible (GeometryReader), jamais de
/// valeur fixe en points ; la ligne du bas prend la marge basse de l'écran (coins arrondis), centrée et
/// rentrée, les boutons restent dans la zone sûre.
private struct RestView: View {
    @EnvironmentObject private var model: WatchSessionModel
    let state: WatchSessionState
    let rest: WatchSessionState.Rest

    var body: some View {
        GeometryReader { geo in
            // Marge basse ignorée (ignoresSafeArea) : geo couvre tout l'écran sous le titre, et
            // safeAreaInsets.bottom dit la part réservée aux coins arrondis
            let inset = geo.safeAreaInsets.bottom
            let m = RestLayout(size: CGSize(width: geo.size.width, height: geo.size.height - inset), bottomInset: inset)
            VStack(spacing: m.spacing) {
                RestRing(rest: rest, tint: WatchTint.color(state.tint), diameter: m.ring)
                controls(m)
                footer
                    .lineLimit(1)
                    .minimumScaleFactor(0.6)
                    .padding(.horizontal, geo.size.width * 0.1)
                    .frame(width: geo.size.width, height: m.footer)
            }
            .frame(width: geo.size.width, height: geo.size.height, alignment: .bottom)
        }
        .ignoresSafeArea(.container, edges: .bottom)
    }

    /// iPhone injoignable ou geste perdu d'abord (sinon le bouton semble ne rien faire), puis la suite
    @ViewBuilder private var footer: some View {
        if !model.reachable || model.failed {
            ConnectionNote()
        } else if let exercise = state.exercise, !exercise.isEmpty {
            Text(L("Ensuite : \(exercise)", "Next: \(exercise)"))
                .font(.footnote)
                .foregroundStyle(.secondary)
                .accessibilityLabel(L("Ensuite : \(exercise), série \(state.setNo ?? 1)", "Next: \(exercise), set \(state.setNo ?? 1)"))
        }
    }

    private func controls(_ m: RestLayout) -> some View {
        HStack(spacing: m.spacing) {
            Button { model.adjustRest(-15) } label: { label("−15") }
                .frame(width: m.side)
                .accessibilityLabel(L("Moins 15 secondes", "Minus 15 seconds"))
            Button(action: model.skipRest) { label(L("Passer", "Skip")) }
                .buttonStyle(.borderedProminent)
                .tint(WatchTint.fill)
                .accessibilityHint(L("Arrête le repos", "Ends the rest"))
            Button { model.adjustRest(15) } label: { label("+15") }
                .frame(width: m.side)
                .accessibilityLabel(L("Plus 15 secondes", "Plus 15 seconds"))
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

/// Mesures de l'écran de repos (points), proportionnelles à la zone visible : 162 × ~150 sur 40 mm,
/// 208 × ~190 sur 46 mm. Boutons de 34 à 48 points de haut (cible de toucher watchOS), ligne du bas dans
/// la marge basse de l'écran (au moins 18 points), le reste à l'anneau.
struct RestLayout {
    let spacing: CGFloat
    let button: CGFloat
    let side: CGFloat
    let footer: CGFloat
    let ring: CGFloat

    init(size: CGSize, bottomInset: CGFloat) {
        let w = max(size.width, 1), h = max(size.height, 1)
        spacing = (w * 0.03).rounded()
        side = (w * 0.25).rounded()
        footer = max(bottomInset, 18).rounded()
        // Ce que la ligne du bas prend en plus de la marge basse est pris à la zone visible
        let usable = h - max(0, footer - bottomInset)
        button = min(max(usable * 0.26, 34), 48).rounded()
        // Anneau : la hauteur restante au-dessus des boutons, sans dépasser 80 % de la largeur
        ring = max(40, min(usable - button - 2 * spacing, w * 0.8)).rounded(.down)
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
        .accessibilityLabel(L("Repos restant", "Rest remaining"))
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
            Text(L("\(done) séries sur \(total)", "\(done) of \(total) sets"))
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
            Label(L("iPhone hors de portée", "iPhone out of range"), systemImage: "iphone.slash")
                .font(.footnote)
                .foregroundStyle(.secondary)
        } else if model.failed {
            Label(L("Pas arrivé, réessaie", "Didn't go through, try again"), systemImage: "exclamationmark.triangle")
                .font(.footnote)
                .foregroundStyle(WatchTint.brand)   // l'orange de l'app, pas l'orange système
        }
    }
}
