import { DVR_PLAYBACK_TYPE } from "../../core/progress/types/enums";

/**
 * Arranque de un directo con DVR en el flavour normal (PLAYER-588).
 *
 * En la primera carga, `onSourceChanged` llama a `dvrProgressManager.reset()` antes de que el
 * `useEffect` cree el gestor, así que el goToLive diferido que arma `reset()` no existía y el
 * player se quedaba donde lo dejara el nativo. Se pide al crear el gestor (`initialGoToLive`),
 * una vez por montaje:
 *
 *   - iOS: AVPlayer arranca a unos segundos del final del rango buscable y el goToLive lo lleva
 *     a ese final, como tras un cambio de fuente.
 *   - Android: no. ExoPlayer ya arranca en su posición por defecto del directo y el reposo que
 *     miden las apps (44–51 s en RFEF) está calibrado con ese arranque.
 *   - Solo en modo WINDOW: en PROGRAM el seek al inicio del programa lo hace `checkInitialSeek`.
 *   - Nunca en un falso VOD (directo con `start` y `end`): es un tramo cerrado.
 */
export interface InitialGoToLiveInput {
	platformOS: string;
	/** Modo inicial del gestor (`props.playerProgress.liveValues.playbackType`); sin él, WINDOW. */
	playbackType?: DVR_PLAYBACK_TYPE;
	/** La fuente ya cargada es un falso VOD (`SourceClass.isFakeVOD`). */
	isFakeVOD?: boolean;
}

export const shouldArmInitialGoToLive = ({
	platformOS,
	playbackType,
	isFakeVOD,
}: InitialGoToLiveInput): boolean =>
	platformOS === "ios" &&
	!isFakeVOD &&
	(playbackType === undefined || playbackType === DVR_PLAYBACK_TYPE.WINDOW);

/**
 * En `handleOnLoad`: un falso VOD no va al directo. Si los manifests llegan después de montar el
 * player, el gestor se crea sin fuente (no se sabe si es un falso VOD) y `reset()` lo arma igual
 * en `onSourceChanged`; aquí se cancela con `cancelDeferredGoToLive()`.
 */
export const shouldCancelInitialGoToLiveOnLoad = ({
	isDVR,
	isFakeVOD,
}: {
	isDVR?: boolean;
	isFakeVOD?: boolean;
}): boolean => !!isDVR && !!isFakeVOD;
