/**
 * Qué hacer con la URL que informa el receptor de Cast (PLAYER-599).
 *
 * - `own-content`: es lo que este player ha cargado (o a lo que se ha unido):
 *   mandan los metadatos de las props.
 * - `remote-change`: otro dispositivo ha puesto otro contenido en la tele.
 * - `ignore`: nada que hacer. También desde nuestro LOAD hasta que la tele
 *   informa de nuestro contenido: durante ese rato sigue informando del que
 *   tenía (a veces el primer estado llega después del LOAD), y eso no es un
 *   cambio hecho desde otro dispositivo. Antes se tomaba por uno, y el player
 *   se quedaba con el título y el póster del contenido anterior.
 */
export type CastRemoteSyncDecision = "ignore" | "own-content" | "remote-change";

export interface CastRemoteSyncInput {
	/** URL (contentId) que informa el receptor. */
	castUrl?: string | null;
	/** Última URL dada por buena (la nuestra o la del último cambio remoto). */
	localLoadedUrl?: string | null;
	/** URL del último LOAD de este player (o del contenido al que se unió). */
	ownLoadUrl?: string | null;
	/** Hay un LOAD nuestro del que la tele aún no ha informado. */
	awaitingOwnLoad?: boolean;
}

export function decideCastRemoteSync({
	castUrl,
	localLoadedUrl,
	ownLoadUrl,
	awaitingOwnLoad = false,
}: CastRemoteSyncInput): CastRemoteSyncDecision {
	if (!castUrl) return "ignore";
	if (ownLoadUrl && castUrl === ownLoadUrl) return "own-content";
	if (awaitingOwnLoad) return "ignore";
	if (localLoadedUrl && castUrl !== localLoadedUrl) return "remote-change";
	return "ignore";
}
