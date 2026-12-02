import Foundation
import ActivityKit

/// Live Activity du repos, partagée entre l'app (qui la démarre, la met à jour et la termine)
/// et l'extension RestActivity (qui la dessine). Ce fichier appartient aux deux cibles.
///
/// Données fixes : la séance. Données variables (ContentState) : l'heure de fin, la durée totale
/// et la série suivante. Le compte à rebours n'est jamais envoyé : l'extension le dessine à partir
/// de l'heure de fin (Text(timerInterval:)), sans mise à jour chaque seconde.
/// Apple : ActivityKit › ActivityAttributes ; données fixes et variables limitées à 4 Ko en tout.
struct RestActivityAttributes: ActivityAttributes {
    struct ContentState: Codable, Hashable {
        /// Heure de fin du repos
        var endDate: Date
        /// Durée totale du repos en secondes (anneau de progression), ajustée par ±15 s
        var totalSeconds: Int
        /// Série qui suit le repos, absente quand toutes les séries sont faites
        var next: NextSet?
        /// « effort » pendant le chrono d'une série en durée (gainage…), absent pour un repos.
        /// Champs facultatifs : une Live Activity d'une version précédente se décode toujours.
        var phase: String?
        /// Nom affiché pendant l'effort (« Gainage latéral · côté 2 »)
        var label: String?

        var isEffort: Bool { phase == "effort" }
        /// Titre de l'activité : nom de l'exercice pendant l'effort, « Repos » sinon
        func title(stale: Bool) -> String {
            isEffort ? (stale ? L("Terminé", "Done") : (label ?? L("Effort", "Work"))) : (stale ? L("Repos terminé", "Rest over") : L("Repos", "Rest"))
        }

        /// Début théorique du repos : fin moins la durée totale (borné pour rester un intervalle valide)
        var startDate: Date { endDate.addingTimeInterval(-Double(max(1, totalSeconds))) }
        var interval: ClosedRange<Date> { startDate...max(endDate, startDate) }
    }

    /// « Ensuite : Squat · série 3/4 · 80 kg × 8 » ; la charge est déjà mise en forme par l'app
    /// (unité, virgule décimale), vide quand aucune répétition n'est prévue.
    struct NextSet: Codable, Hashable {
        var exercise: String
        var set: Int
        var load: String
        /// Nombre de séries de travail de l'exercice (build 68). Facultatif : absent d'un JS plus
        /// ancien ou d'une Live Activity déjà affichée, la ligne reste « série 3 ».
        var of: Int? = nil

        /// « série 3/4 », ou « série 3 » sans total connu (ou un total plus petit : série en plus)
        var setText: String {
            if let total = self.of, total >= self.set, total > 1 { return L("série \(self.set)/\(total)", "set \(self.set)/\(total)") }
            return L("série \(self.set)", "set \(self.set)")
        }
    }

    /// Nom de la séance (« Push », « Haut du corps »…)
    var sessionTitle: String
    /// Couleur de la séance : nom de couleur système (« orange »…) ou « #RRGGBB » ; l'app envoie l'orange MDLF « #FF7A1A »
    var tint: String
}
