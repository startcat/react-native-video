/// Cuándo avisar a JS de que el vídeo ya no está cargando (PLAYER-605).
///
/// JS enciende su estado de carga al poner la fuente, y lo apagan `onReadyForDisplay` o un
/// `onVideoBuffer` en false. Con AirPlay ya conectado al abrir un directo no llega ninguno: el
/// dispositivo no pinta ninguna imagen y, si no se vacía el buffer, `_isBuffering` no llega a ser
/// true. La tele reproducía y la app seguía en «cargando».
enum RCTBufferingEnd {
    /// - Con AirPlay, siempre que AVPlayer reproduce, aunque `_isBuffering` ya fuera false.
    /// - Sin AirPlay, solo si había un buffering abierto (EITB-1844).
    static func shouldNotify(isPlaying: Bool, isBuffering: Bool, isExternalPlaybackActive: Bool) -> Bool {
        isPlaying && (isBuffering || isExternalPlaybackActive)
    }
}
