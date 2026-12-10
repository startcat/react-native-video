import CoreMedia

/// Tiempo de un directo referido al inicio de su ventana buscable (PLAYER-588).
///
/// En un directo, `AVPlayerItem.currentTime()` va en la línea de tiempo del item, cuyo 0 es el
/// principio de la primera playlist cargada. Con una ventana deslizante (directo sin `?start=`)
/// el inicio de `seekableTimeRanges` avanza y ese tiempo ya no sirve como posición en la ventana.
/// ExoPlayer da la posición referida a la ventana y el gestor de DVR del fork cuenta con eso:
/// `currentTime` va de 0 a `seekableDuration`. Aquí se hace la misma cuenta en iOS.
///
/// - Con la ventana anclada (`?start=`, como la ponen las apps de EITB) el inicio del rango se
///   queda en 0 y las cuentas dan lo mismo que antes.
/// - En VOD (duración numérica) el desplazamiento es 0: no cambia nada.
enum RCTLiveTimeBase {
    /// Inicio de la ventana en la línea de tiempo del item (s): el inicio del rango buscable si el
    /// item es un directo (duración indefinida), o 0 si no lo es o no hay un rango válido.
    static func windowStart(itemDuration: CMTime, seekableRange: CMTimeRange?) -> Double {
        guard itemDuration.isIndefinite, let seekableRange, seekableRange.start.isNumeric else {
            return 0
        }
        let start = CMTimeGetSeconds(seekableRange.start)
        return start.isFinite && start > 0 ? start : 0
    }

    /// Tiempo del item → tiempo de ventana, el que se manda a JS. Nunca negativo: si la ventana ya
    /// ha dejado atrás la posición (p. ej. tras una pausa larga), la posición es su inicio.
    static func toWindowTime(_ itemTime: Double, windowStart: Double) -> Double {
        guard windowStart > 0 else { return itemTime }
        return max(0, itemTime - windowStart)
    }

    /// Tiempo de ventana, el que pide JS → tiempo del item, el que entiende AVPlayer.
    static func toItemTime(_ windowTime: Double, windowStart: Double) -> Double {
        return windowTime + windowStart
    }
}
