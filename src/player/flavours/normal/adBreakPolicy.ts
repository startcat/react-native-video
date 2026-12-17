/**
 * Inicio de un corte de IMA en el flavour normal (PLAYER-592).
 *
 * El corte empieza con `CONTENT_PAUSE_REQUESTED`, no con `STARTED`. En Android, entre los
 * dos el reproductor ya está en el anuncio y sus ticks llegan como progreso: con
 * `seekableDuration` igual a la duración del anuncio y `currentTime` ≈ 0. Si la guarda
 * de anuncio (`isPlayingAdRef`) no está puesta, esos ticks pasan por el contenido: la
 * duración del VOD se quedaba en la del anuncio (RFEF, mid-roll saltado al empezar
 * pasado el corte) y la app recibía el `currentTime` del anuncio como progreso.
 */

const AD_BREAK_OPENING_EVENTS = new Set(["CONTENT_PAUSE_REQUESTED", "AD_BREAK_STARTED", "STARTED"]);

/** El evento abre un corte: desde aquí, el progreso y el `onLoad` son del anuncio. */
export function opensAdBreak(event: string | null | undefined): boolean {
	return typeof event === "string" && AD_BREAK_OPENING_EVENTS.has(event);
}

/**
 * Con AirPlay, el póster tapa el vídeo porque la imagen está en la tele. Con
 * `skipOnExternalPlayback` los reproductores de IMA no salen del dispositivo: si la tele se
 * conecta durante un anuncio, el anuncio sigue aquí y el póster no puede taparlo (PLAYER-606).
 */
export function showsExternalPoster(state: {
	isExternalPlaybackActive: boolean;
	isPlayingAd: boolean;
	skipAdsOnExternalPlayback?: boolean;
}): boolean {
	return (
		state.isExternalPlaybackActive && !(state.isPlayingAd && !!state.skipAdsOnExternalPlayback)
	);
}

/**
 * Un `onLoad` que llega con el corte sin cerrar. En Android el nativo solo avisa de la carga del contenido, y tras un
 * pre-roll el aviso puede adelantarse unos milisegundos al `CONTENT_RESUME_REQUESTED` de IMA: si se descarta, el menú
 * de audio y subtítulos se queda vacío. En iOS puede ser la carga del propio anuncio.
 */
export function loadDuringAdIsContent(platform: string, sourceType: string | null): boolean {
	return platform === "android" && sourceType === "content";
}
