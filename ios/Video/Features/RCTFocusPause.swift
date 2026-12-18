/// La pausa que pone el reproductor cuando la app pierde el foco, y cuándo hay que quitarla (PLAYER-618).
///
/// El centro de control, un aviso del sistema o una llamada quitan el foco sin mandar la app a segundo
/// plano. Al recuperarlo se miraba si el vídeo seguía en marcha, pero la propia pausa ya lo había dejado
/// como parado: no se reanudaba nunca, y JS seguía enseñando el botón de pausa.
///
/// Aquí se recuerda quién puso la pausa. Solo se quita la nuestra, y solo si JS no ha pausado entretanto.
struct RCTFocusPause {
    private var isOurs = false

    /// La app pierde el foco. true si hay que pausar el vídeo.
    mutating func focusLost(isPlaying: Bool, keepsPlaying: Bool) -> Bool {
        guard isPlaying, !keepsPlaying else { return false }
        isOurs = true
        return true
    }

    /// La app recupera el foco. true si hay que reanudar el vídeo.
    mutating func focusRecovered(isPausedByJS: Bool) -> Bool {
        defer { isOurs = false }
        return isOurs && !isPausedByJS
    }

    /// Si la pausa la ha pedido JS. Durante un anuncio, `_paused` no lo dice: IMA pausa el contenido con
    /// la misma marca. Lo que pidió JS está en `pausedBeforeAd` (PLAYER-587), que también se actualiza si
    /// pausa el anuncio. Mirando `_paused`, el anuncio no se reanudaba nunca al volver el foco.
    static func isPausedByJS(paused: Bool, isAdPlaying: Bool, pausedBeforeAd: Bool?) -> Bool {
        guard isAdPlaying, let pausedBeforeAd else { return paused }
        return pausedBeforeAd
    }
}
