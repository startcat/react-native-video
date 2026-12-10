/*
 *  Handler específico para eventos de reproducción
 *
 */

import {
	PlayerAnalyticsEvents,
	type PositionUpdateParams,
	type ProgressParams,
} from "@overon/react-native-overon-player-analytics-plugins";
import { PlayerError } from "../../../core/errors";

import type {
	OnBufferData,
	OnPlaybackStateChangedData,
	OnProgressData,
	OnSeekData,
} from "../../../../specs/VideoNativeComponent";

export class PlaybackEventsHandler {
	private analyticsEvents: PlayerAnalyticsEvents;
	private isSeekInProgress = false;
	private seekFromPosition?: number;
	private seekToPosition?: number;
	// Último tick de contenido que ha salido para los plugins. Un plugin que llega
	// con el vídeo en marcha lo recibe antes de su onPlay, para empezar a medir
	// desde la posición real (PLAYER-580).
	private lastContentTick?: {
		positionUpdate: PositionUpdateParams;
		progress: ProgressParams;
	};

	constructor(analyticsEvents: PlayerAnalyticsEvents) {
		this.analyticsEvents = analyticsEvents;
	}

	handleProgress = (
		data: OnProgressData,
		positionMs: number,
		durationMs: number,
		isAdActive: boolean = false,
		isAdBreakOpen: boolean = false
	) => {
		// Durante un break: no emitir onPositionUpdate ni onProgress (el progreso
		// del Video nativo no se refiere al contenido). Tampoco actuamos sobre el
		// seek-detection: en IMA el contenido está pausado durante el ad y no
		// concurren seeks; el próximo onProgress real del contenido lo cerrará.
		if (isAdActive) {
			return;
		}

		// Si hay un seek en progreso, verificar si ya llegamos a la posición objetivo
		if (this.isSeekInProgress && this.seekToPosition !== undefined) {
			const tolerance = 1000; // 1 segundo de tolerancia
			const currentPos = positionMs;
			const targetPos = this.seekToPosition;

			// Si estamos cerca de la posición objetivo, el seek terminó
			if (Math.abs(currentPos - targetPos) <= tolerance) {
				this.finishSeek(currentPos);
			}
		}

		// Actualizar posición - se dispara con cada evento onProgress del Video
		const positionUpdate: PositionUpdateParams = {
			position: positionMs,
			duration: durationMs,
			bufferedPosition: data.seekableDuration * 1000,
		};
		this.analyticsEvents.on("onPositionUpdate", positionUpdate);

		// Disparar evento de progreso - ya viene con la frecuencia correcta del reproductor
		const percentageWatched = durationMs > 0 ? (positionMs / durationMs) * 100 : 0;

		const progress: ProgressParams = {
			position: positionMs,
			duration: durationMs,
			percentageWatched,
		};
		this.analyticsEvents.on("onProgress", progress);

		// Con el corte abierto y aún sin anuncio, el nativo manda un tick con la
		// posición y la duración del anuncio (A15, PLAYER-538): no es contenido.
		if (!isAdBreakOpen) {
			this.lastContentTick = { positionUpdate, progress };
		}
	};

	handlePlaybackStateChange = (data: OnPlaybackStateChangedData, wasPlaying: boolean) => {
		if (data.isPlaying && !wasPlaying) {
			this.analyticsEvents.on("onPlay", undefined);
		} else if (!data.isPlaying && wasPlaying) {
			this.analyticsEvents.on("onPause", undefined);
		}
	};

	handleBuffer = (data: OnBufferData, wasBuffering: boolean) => {
		if (data.isBuffering && !wasBuffering) {
			this.analyticsEvents.on("onBufferStart", undefined);
		} else if (!data.isBuffering && wasBuffering) {
			this.analyticsEvents.on("onBufferStop", undefined);

			// Si había un seek en progreso y ya no está buffeando,
			// es posible que el seek haya terminado
			if (this.isSeekInProgress) {
				// Esperamos al próximo onProgress para confirmar la posición
				console.log(
					"[PlaybackEventsHandler] Seek buffering finished, waiting for position confirmation"
				);
			}
		}
	};

	handleSeek = (data: OnSeekData, fromPositionMs: number) => {
		try {
			const toPositionMs = data.currentTime * 1000;

			// Iniciar el seek
			if (!this.isSeekInProgress) {
				this.analyticsEvents.on("onSeekStart", undefined);
				this.isSeekInProgress = true;
				this.seekFromPosition = fromPositionMs;
				this.seekToPosition = toPositionMs;

				console.log(
					`[PlaybackEventsHandler] Seek started: ${fromPositionMs}ms -> ${toPositionMs}ms`
				);
			}

			// No disparamos onSeekEnd aquí - esperamos a que onProgress o onBuffer nos confirmen
		} catch (error) {
			throw new PlayerError("PLAYER_SEEK_TRACKING_ERROR", { originalError: error });
		}
	};

	private finishSeek = (currentPositionMs: number) => {
		try {
			if (this.isSeekInProgress) {
				this.analyticsEvents.on("onSeekEnd", {
					position: currentPositionMs,
					fromPosition: this.seekFromPosition,
				});

				this.analyticsEvents.on("onPositionChange", {
					position: currentPositionMs,
					playbackRate: 1.0, // Esto debería venir del estado del reproductor
				});

				console.log(`[PlaybackEventsHandler] Seek finished at: ${currentPositionMs}ms`);

				// Limpiar estado del seek
				this.isSeekInProgress = false;
				this.seekFromPosition = undefined;
				this.seekToPosition = undefined;
			}
		} catch (error) {
			throw new PlayerError("PLAYER_SEEK_TRACKING_ERROR", { originalError: error });
		}
	};

	stop = (reason: "user" | "error" | "completion" | "navigation" = "user") => {
		this.analyticsEvents.on("onStop", { reason });
	};

	// Método para forzar el final del seek si es necesario
	forceSeekEnd = (currentPositionMs: number) => {
		if (this.isSeekInProgress) {
			console.log("[PlaybackEventsHandler] Forcing seek end");
			this.finishSeek(currentPositionMs);
		}
	};

	// Fuente nueva: la posición del tick anterior ya no vale.
	clearLastContentTick = () => {
		this.lastContentTick = undefined;
	};

	// Getters para acceso al estado
	getLastContentTick = () => this.lastContentTick;
	getIsSeekInProgress = () => this.isSeekInProgress;
	getSeekFromPosition = () => this.seekFromPosition;
	getSeekToPosition = () => this.seekToPosition;
}
