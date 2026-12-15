import AVFoundation
import QuartzCore

/// Los AVPlayer con los que IMA pinta los anuncios (PLAYER-606).
///
/// IMA los crea dentro de la vista del vídeo y los deja vivos al acabar el corte. Como cualquier
/// AVPlayer, pueden salir por AirPlay: si la tele se conecta después de un anuncio visto en el
/// dispositivo, uno de ellos se queda con la ruta al reanudar, y el contenido pierde la tele y se para.
/// El SDK no los expone, así que se buscan por sus capas.
enum RCTAdPlayers {
    /// Deja en el dispositivo todos los reproductores que cuelgan de `layer` menos `contentPlayer`.
    /// Devuelve cuántos son.
    @discardableResult
    static func keepOnDevice(under layer: CALayer, contentPlayer: AVPlayer?) -> Int {
        #if os(visionOS)
            return 0
        #else
            var pending = [layer]
            var count = 0
            while let current = pending.popLast() {
                if let player = (current as? AVPlayerLayer)?.player, player !== contentPlayer {
                    player.allowsExternalPlayback = false
                    count += 1
                }
                pending.append(contentsOf: current.sublayers ?? [])
            }
            return count
        #endif
    }
}
