import Foundation

/// Si el contenido se ve mientras espera a IMA (EITB-2168/2169/2170).
///
/// Desde PLAYER-591, el contenido no arranca hasta que IMA decide el pre-roll (`RCTAdStartGate`),
/// pero `AVPlayerLayer` pinta el primer fotograma en cuanto el item está listo, aunque el player
/// siga parado. En el iPhone, con GUAU en directo, ese fotograma fijo se veía entre 0,1 y 0,3 s
/// antes del anuncio. La guía de IMA pide que no se vea nada del contenido antes del pre-roll.
///
/// Este tipo solo decide; `RCTVideo` oculta o muestra su `AVPlayerLayer`. El anuncio va en la vista
/// de IMA (una subvista de `RCTVideo`), así que ocultar la capa del contenido no lo tapa.
/// - Con la espera armada, el contenido no se ve (`arm`).
/// - Sin pre-roll (`startContent`), se ve al arrancar.
/// - Con pre-roll (`adBreak`), sigue sin verse hasta que acaba el corte (`adBreakEnded`).
/// - Si el contenido avanza por cualquier camino, se ve (red de seguridad).
struct RCTAdContentCurtain {
    private(set) var hidesContent = false

    /// Fuente nueva: no se ve si va a esperar a IMA.
    mutating func arm(holding: Bool) {
        hidesContent = holding
    }

    /// Lo que decide la espera del pre-roll.
    mutating func apply(_ outcome: RCTAdStartGate.Outcome) {
        if outcome == .startContent {
            hidesContent = false
        }
    }

    /// IMA devuelve el contenido (fin del corte).
    mutating func adBreakEnded() {
        hidesContent = false
    }

    /// El contenido avanza.
    mutating func contentStartedPlaying() {
        hidesContent = false
    }

    mutating func reset() {
        hidesContent = false
    }
}
