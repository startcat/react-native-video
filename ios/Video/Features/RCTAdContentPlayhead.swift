#if RNUSE_GOOGLE_IMA
    import AVFoundation
    import Foundation
    import GoogleInteractiveMediaAds

    /// Posición del contenido que lee IMA cuando JS decide los cortes (EITB-2119).
    ///
    /// IMA lanza, al empezar, el último corte sin ver antes de la posición que lee: con una posición de
    /// inicio en el minuto 20 iba a por el mid-roll del 10 y nunca a por el pre-roll. Mientras el
    /// pre-roll está por decidir, aquí lee 0; después, la posición real.
    final class RCTAdContentPlayhead: NSObject, IMAContentPlayhead {
        @objc private(set) dynamic var currentTime: TimeInterval = 0

        private weak var player: AVPlayer?
        private var observer: Any?
        private var holdsAtStart = true

        init(avPlayer: AVPlayer) {
            player = avPlayer
            super.init()
            observer = avPlayer.addPeriodicTimeObserver(
                forInterval: CMTime(value: 1, timescale: 5),
                queue: .main
            ) { [weak self] time in
                self?.publish(time)
            }
        }

        deinit {
            stop()
        }

        /// El pre-roll ya ha sonado o no va a sonar: IMA pasa a leer la posición real.
        func releaseStart() {
            guard holdsAtStart else { return }
            holdsAtStart = false
            if let player { publish(player.currentTime()) }
        }

        func stop() {
            if let observer { player?.removeTimeObserver(observer) }
            observer = nil
        }

        private func publish(_ time: CMTime) {
            guard !holdsAtStart, time.isNumeric else { return }
            currentTime = max(0, time.seconds)
        }
    }
#endif
