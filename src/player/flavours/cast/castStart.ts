/**
 * Dónde empieza un contenido en la tele (PLAYER-602).
 *
 * El receptor pone los anuncios de entrada en la posición 0 y se los salta si la
 * carga pide otra. En un VOD la app ya elige la posición. Un directo se manda
 * siempre sin ella: con `playerProgress.castSkipLiveEntryAd` se pide una que
 * queda después del final de la ventana, y la tele empieza en el directo. Una
 * posición pequeña (1 s) también evita el anuncio, pero deja la tele al
 * principio de la ventana, aunque el directo no tenga DVR.
 */

/**
 * Segundos que quedan después del final de cualquier ventana, también si la tele
 * cuenta en hora absoluta (hoy, unos 1,8e9).
 */
export const CAST_AFTER_LIVE_EDGE_SECONDS = 1e10;

export interface CastStart {
	startPosition: number;
	/** `isDVR` para el módulo de Cast, no para el player. */
	isDVR?: boolean;
}

export function resolveCastStart({
	isLive,
	isDVR,
	sourceStartMs,
	skipLiveEntryAd,
}: {
	isLive?: boolean;
	isDVR?: boolean;
	/** Posición de la fuente de un VOD, en milisegundos. */
	sourceStartMs?: number;
	skipLiveEntryAd?: boolean;
}): CastStart {
	if (!isLive) return { startPosition: sourceStartMs ? sourceStartMs / 1000 : 0, isDVR };
	if (!skipLiveEntryAd) return { startPosition: 0, isDVR };
	// El módulo de Cast solo respeta la posición de un directo si tiene DVR; sin
	// él manda siempre -1 (`calculateStartPosition`).
	return { startPosition: CAST_AFTER_LIVE_EDGE_SECONDS, isDVR: true };
}
