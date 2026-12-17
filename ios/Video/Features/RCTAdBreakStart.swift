import Foundation

/// En qué punto está el corte de IMA cuando los cortes los decide JS (EITB-2119).
///
/// IMA a veces pide reanudar el contenido al ofrecer o arrancar un corte y, menos de un segundo después, la pausa.
/// Ese `CONTENT_RESUME_REQUESTED` no es un final. Tampoco hay que confundirlo con el final del corte que suena, que
/// puede llegar con el siguiente ya ofrecido. Este tipo solo decide; `RCTIMAAdsManager` aplica el resultado.
struct RCTAdBreakStart {
    enum Resume {
        /// Acaba el corte que sonaba, o uno que no llegó a sonar.
        case endsBreak
        /// Llega antes que la pausa del corte ofrecido o arrancado.
        case isEarly
    }

    /// Corte ofrecido por IMA y sin contestar (s: 0 pre-roll, -1 post-roll).
    private var offeredOffset: Double?
    /// Desde `start()` hasta que IMA pide la pausa.
    private var isStarting = false
    private var isPlaying = false
    private var hasEarlyResume = false

    /// Corte arrancado cuya reanudación ha llegado antes que la pausa: si la pausa no llega, no va a sonar.
    var waitsForPause: Bool {
        return isStarting && hasEarlyResume
    }

    mutating func offer(at timeOffset: Double) {
        offeredOffset = timeOffset
    }

    /// El corte al que contesta JS, o nil si no hay ninguno por contestar.
    mutating func answer(play: Bool) -> Double? {
        guard let timeOffset = offeredOffset else { return nil }
        offeredOffset = nil
        isStarting = play
        if !play {
            hasEarlyResume = false
        }
        return timeOffset
    }

    mutating func pauseRequested() {
        giveUpStart()
        isPlaying = true
    }

    mutating func resumeRequested() -> Resume {
        if !isPlaying && (isStarting || offeredOffset != nil) {
            hasEarlyResume = true
            return .isEarly
        }
        isPlaying = false
        return .endsBreak
    }

    /// El corte arrancado no va a sonar.
    mutating func giveUpStart() {
        isStarting = false
        hasEarlyResume = false
    }

    /// Anuncios soltados o con un error: no queda nada por contestar.
    mutating func reset() {
        self = RCTAdBreakStart()
    }
}
