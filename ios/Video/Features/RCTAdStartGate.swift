import Foundation

/// Espera del contenido a la decisión de IMA sobre el pre-roll (PLAYER-591).
///
/// IMA cliente en iOS pide pausar el contenido para el pre-roll (`CONTENT_PAUSE_REQUESTED`) cuando
/// el contenido ya suena. El fork pedía los anuncios en el primer tick que avanzaba, así que en un
/// VOD sonaba ~1 s de contenido antes del corte, y el SDK de NPAW partía la vista en dos. En directo
/// pasaba lo mismo cuando el contenido arrancaba antes que el corte: Youbora mandaba el /start y el
/// /joinTime antes y no había join tras el /adBreakStop. La guía de IMA para iOS no arranca el
/// contenido hasta saber si hay pre-roll.
///
/// Este tipo solo decide; `RCTVideo` lo alimenta con lo que pasa y aplica el resultado:
/// - Con anuncios por pedir, el contenido espera desde que hay item (`arm`). Un `play` de JS mientras
///   tanto se guarda, pero no llega a AVPlayer.
/// - En VOD y en directo, la espera acaba cuando IMA pausa para el pre-roll (`adBreak`: manda el
///   anuncio) o cuando ya se sabe que no lo habrá: VMAP sin corte en 0, `LOADED` de otro corte, PiP,
///   un error, un `LOG` antes del corte, la reanudación o el tiempo máximo (`startContent`).
/// - Hay una sola decisión por fuente: lo que llega después ya no toca el contenido (`idle`).
struct RCTAdStartGate {
    enum Event: Equatable {
        /// El item está listo (VOD o directo): se sigue esperando a IMA.
        case itemReady
        /// `adsLoadedWith`: los cortes del VMAP (s; 0 pre-roll, -1 post-roll). Vacío con un VAST suelto.
        case adsLoaded(cuePoints: [Double])
        /// `LOADED`: el `timeOffset` del pod del anuncio, y si el fork va a llamar a `start()`
        /// (con PiP no lo hace).
        case adLoaded(timeOffset: Double?, willStart: Bool)
        case contentPauseRequested
        case contentResumeRequested
        /// Fallo del loader, error del manager o un `data:` que no se decodifica.
        case adsFailed
        /// `LOG` de IMA (error no fatal): con la espera en marcha, el pre-roll no ha salido.
        case adLog
        case allAdsCompleted
        case pictureInPicture
        case timeout
    }

    enum Outcome: Equatable {
        /// No había espera: lo de siempre.
        case idle
        case keepWaiting
        /// La espera acaba: el contenido arranca si JS no lo tiene en pausa.
        case startContent
        /// La espera acaba con el pre-roll: el contenido sigue parado y manda el anuncio.
        case adBreak
    }

    private(set) var isHolding = false

    /// Fuente nueva en el player: se espera si va a haber petición de anuncios.
    mutating func arm(adsPending: Bool) {
        isHolding = adsPending
    }

    mutating func reset() {
        isHolding = false
    }

    mutating func handle(_ event: Event) -> Outcome {
        guard isHolding else { return .idle }

        let outcome: Outcome
        switch event {
        case .itemReady:
            outcome = .keepWaiting
        case let .adsLoaded(cuePoints):
            outcome = Self.expectsPreroll(cuePoints: cuePoints) ? .keepWaiting : .startContent
        case let .adLoaded(timeOffset, willStart):
            if !willStart {
                outcome = .startContent
            } else if let timeOffset, timeOffset != 0 {
                outcome = .startContent
            } else {
                outcome = .keepWaiting
            }
        case .contentPauseRequested:
            outcome = .adBreak
        case .contentResumeRequested, .adsFailed, .adLog, .allAdsCompleted, .pictureInPicture, .timeout:
            outcome = .startContent
        }

        if outcome != .keepWaiting {
            isHolding = false
        }
        return outcome
    }

    /// Un VAST suelto (sin cortes) se pone al principio; un VMAP, solo si tiene un corte en 0.
    static func expectsPreroll(cuePoints: [Double]) -> Bool {
        return cuePoints.isEmpty || cuePoints.contains(0)
    }

    /// Lo más que se espera a IMA (s): la suma de los tiempos de la app (petición VAST y carga del
    /// anuncio), y nunca menos de 8 s. Es solo un respaldo: con un fallo, IMA avisa antes.
    static func maxWaitSeconds(vastLoadTimeoutMs: Double, mediaLoadTimeoutMs: Double) -> TimeInterval {
        let appMs = max(vastLoadTimeoutMs, 0) + max(mediaLoadTimeoutMs, 0)
        return max(appMs, minimumWaitMs) / 1000
    }

    private static let minimumWaitMs: Double = 8000
}
