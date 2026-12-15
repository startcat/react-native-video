/// Cuándo ha empezado a verse el vídeo en la tele, con AirPlay ya conectado al abrirlo (PLAYER-605).
///
/// JS enciende su estado de carga al poner la fuente, y lo apagan `onReadyForDisplay` o un
/// `onVideoBuffer` en false. Con AirPlay no llega ninguno: el dispositivo no pinta ninguna imagen y,
/// si no se vacía el buffer, `_isBuffering` no llega a ser true. La tele reproducía y la app seguía en
/// "cargando".
///
/// No basta con que AVPlayer diga que reproduce: puede hacerlo con la tele parada en 00:00 (sin la
/// clave de DRM, PLAYER-607), y ahí el aviso de carga lenta tiene que salir. Cuenta que el tiempo avance.
struct RCTExternalStart {
    /// Menos que esto no es avance: hay una lectura a pocas milésimas de 0 al ponerse en marcha.
    private static let minStepSeconds = 0.1
    /// Más que esto entre dos lecturas es un salto (posición inicial, borde del directo), no avance.
    private static let maxStepSeconds = 5.0

    private var lastTime: Double?
    private var isNotified = false

    mutating func reset() {
        self = RCTExternalStart()
    }

    /// true una sola vez por fuente, en la primera lectura en la que el vídeo avanza en la tele.
    mutating func advanced(to time: Double, isPlaying: Bool, isExternalPlaybackActive: Bool) -> Bool {
        guard time.isFinite else { return false }
        guard let previous = lastTime else {
            lastTime = time
            return false
        }
        let step = time - previous
        // Los pasos cortos se acumulan hasta llegar al mínimo.
        guard step < 0 || step >= Self.minStepSeconds else { return false }
        lastTime = time
        guard !isNotified, isPlaying, isExternalPlaybackActive, step > 0, step <= Self.maxStepSeconds else { return false }
        isNotified = true
        return true
    }
}
