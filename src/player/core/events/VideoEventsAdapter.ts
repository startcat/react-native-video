/*
 *  Adaptador principal que conecta eventos del Video con PlayerAnalyticsEvents
 *
 */

import {
	PlayerAnalyticsEvents,
	createHandlerError,
	type AnalyticsEventMap,
	type AnalyticsPluginV2,
} from "@overon/react-native-overon-player-analytics-plugins";

import type {
	OnAudioTracksData,
	OnBandwidthUpdateData,
	OnBufferData,
	OnLoadStartData,
	OnPlaybackMetricsData,
	OnPlaybackRateChangeData,
	OnPlaybackStateChangedData,
	OnProgressData,
	OnSeekData,
	OnTimedMetadataData,
	OnVideoAspectRatioData,
	OnVideoErrorData,
	OnVideoTracksData,
	OnVolumeChangeData,
} from "../../../specs/VideoNativeComponent";

import type { OnLoadData, OnReceiveAdEventData, OnTextTracksData } from "../../../types/events";

import { AdEventsHandler } from "./handlers/AdEventsHandler";
import { ErrorEventsHandler } from "./handlers/ErrorEventsHandler";
import { MetadataEventsHandler } from "./handlers/MetadataEventsHandler";
import { PlaybackEventsHandler } from "./handlers/PlaybackEventsHandler";
import { QualityEventsHandler } from "./handlers/QualityEventsHandler";
import { TrackEventsHandler } from "./handlers/TrackEventsHandler";

const isPluginV2 = (plugin: unknown): plugin is AnalyticsPluginV2 =>
	typeof (plugin as Partial<AnalyticsPluginV2> | undefined)?.on === "function";

// Un evento a un solo plugin, sin pasar por PlayerAnalyticsEvents. Como el
// dispatcher del framework, el fallo de un plugin no corta a los demas.
const sendToPlugin = <E extends keyof AnalyticsEventMap>(
	plugin: AnalyticsPluginV2,
	event: E,
	payload: AnalyticsEventMap[E]
) => {
	try {
		plugin.on(event, payload);
	} catch (error) {
		console.warn(`[VideoEventsAdapter] ${String(event)} ha fallado en ${plugin.name}`, error);
	}
};

export class VideoEventsAdapter {
	private analyticsEvents: PlayerAnalyticsEvents;
	private playbackHandler: PlaybackEventsHandler;
	private adHandler: AdEventsHandler;
	private qualityHandler: QualityEventsHandler;
	private errorHandler: ErrorEventsHandler;
	private trackHandler: TrackEventsHandler;
	private metadataHandler: MetadataEventsHandler;

	// Estado interno para tracking
	private isPlaying = false;
	private isBuffering = false;
	private currentPosition = 0;
	private duration = 0;
	private currentPlaybackRate = 1.0;
	private currentVolume = 1.0;
	private isMuted = false;
	private isSessionActive = false;
	// La duracion que onLoad anuncio a los plugins con onDurationChange.
	private announcedDuration = 0;
	// Plugins tardios que llegaron con un anuncio en curso: les falta el onPlay
	// del contenido, que reciben cuando este vuelve (PLAYER-580).
	private pendingContentPlay: AnalyticsPluginV2[] = [];

	constructor(analyticsEvents: PlayerAnalyticsEvents) {
		if (!analyticsEvents) {
			throw createHandlerError("INITIALIZATION_FAILED");
		}

		this.analyticsEvents = analyticsEvents;

		try {
			// Inicializar handlers
			this.playbackHandler = new PlaybackEventsHandler(analyticsEvents);
			this.adHandler = new AdEventsHandler(analyticsEvents);
			this.qualityHandler = new QualityEventsHandler(analyticsEvents);
			this.errorHandler = new ErrorEventsHandler(analyticsEvents);
			this.trackHandler = new TrackEventsHandler(analyticsEvents);
			this.metadataHandler = new MetadataEventsHandler(analyticsEvents);
		} catch (error) {
			throw createHandlerError("INITIALIZATION_FAILED", {
				originalError: error as Error,
			});
		}
	}

	/*
	 * Métodos principales para conectar con el Video component
	 */

	/**
	 * Plugins registrados DESPUES de que la sesion haya arrancado (el host los
	 * recrea en mitad de la reproduccion, p. ej. cuando react-query entrega un
	 * `data` nuevo o cambia el consentimiento). `onCreatePlaybackSession` solo se
	 * emite una vez, asi que sin esto un plugin tardio nunca arranca su sesion — o
	 * la arranca en el siguiente `onLoad`, que con un preroll llega cuando el pod
	 * ya ha terminado (EITB-1702).
	 *
	 * Se les pone al dia a ellos solos, llamando a su `on`: por `analyticsEvents`
	 * los eventos se repetirian a los plugins que ya estaban (PLAYER-580).
	 * - `onCreatePlaybackSession` y `onSourceChange`, como en una carga.
	 * - `onMetadataLoaded` y `onDurationChange`, si `onLoad` ya los mando: sin los
	 *   metadatos, Youbora retiene el primer play hasta su timeout.
	 * - Sin anuncio en curso, el ultimo tick de contenido (`onPositionUpdate` y
	 *   `onProgress`) y, si el contenido suena, `onPlay`: el fork solo lo emite al
	 *   pasar de pausa a play, y sin el un plugin que abre su vista en el primer
	 *   play (Youbora) no mediria hasta la siguiente pausa; en un directo, nunca.
	 *   Si el contenido esta rebufferizando (en iOS `isPlaying` no baja), tambien
	 *   `onBufferStart`, para que su join no salga a 0 ms.
	 * - Con un corte abierto, su `onAdBreakBegin` y el `onAdBegin` del anuncio que
	 *   suena, con lo que recibieron los demas: asi los `End` que vengan despues no
	 *   le quedan huerfanos. Ni el tick ni el `onPlay`: el `onPlay` llega con el
	 *   primer tick del contenido, salvo que antes salga uno para todos.
	 * Los plugins legacy (sin `on`) no reciben nada, como hasta ahora.
	 *
	 * Si la fuente y la lista de plugins cambian en el mismo render, este efecto
	 * corre antes del `onLoadStart` nativo de la fuente nueva: se les pone al dia
	 * con la anterior y luego reciben la nueva como todos. No se distingue.
	 */
	primeLateRegisteredPlugins = (plugins: ReadonlyArray<unknown>) => {
		// Los pendientes de la lista anterior ya se han destruido.
		this.pendingContentPlay = [];
		if (!this.isSessionActive) {
			return;
		}

		const latePlugins = plugins.filter(isPluginV2);
		const adInProgress = this.isAdInProgress();
		const lastTick = this.playbackHandler.getLastContentTick();
		const loadedMetadata = this.metadataHandler.getLastLoadedMetadata();
		const adBreakBegin = this.adHandler.getCurrentAdBreakBegin();
		const adBegin = this.adHandler.getCurrentAdBegin();

		latePlugins.forEach(plugin => {
			sendToPlugin(plugin, "onCreatePlaybackSession", undefined);
			sendToPlugin(plugin, "onSourceChange", undefined);
			if (loadedMetadata) {
				sendToPlugin(plugin, "onMetadataLoaded", loadedMetadata);
			}
			if (this.announcedDuration > 0) {
				sendToPlugin(plugin, "onDurationChange", {
					duration: this.announcedDuration,
					previousDuration: 0,
				});
			}
			if (adInProgress) {
				if (adBreakBegin) {
					sendToPlugin(plugin, "onAdBreakBegin", adBreakBegin);
				}
				if (adBegin) {
					sendToPlugin(plugin, "onAdBegin", adBegin);
				}
				return;
			}
			if (lastTick) {
				sendToPlugin(plugin, "onPositionUpdate", lastTick.positionUpdate);
				sendToPlugin(plugin, "onProgress", lastTick.progress);
			}
			if (this.isPlaying) {
				this.startLatePlugin(plugin);
			}
		});

		if (adInProgress) {
			this.pendingContentPlay = latePlugins;
		}
	};

	onLoadStart = (data: OnLoadStartData) => {
		if (!this.isSessionActive) {
			this.analyticsEvents.on("onCreatePlaybackSession", undefined);
			this.isSessionActive = true;
		}
		// Fuente nueva: los metadatos, la duracion y la posicion de la anterior ya
		// no valen, y los tardios pendientes pasan a ser como los demas (un corte
		// que no cerro no los deja esperando).
		this.announcedDuration = 0;
		this.pendingContentPlay = [];
		this.metadataHandler.clearLastLoadedMetadata();
		this.playbackHandler.clearLastContentTick();
		this.analyticsEvents.on("onSourceChange", undefined);
	};

	onLoad = (data: OnLoadData) => {
		this.duration = data.duration * 1000; // Convertir a milisegundos
		this.currentPosition = data.currentTime * 1000;

		this.metadataHandler.handleLoad(data);
		this.trackHandler.handleTracksLoad(data);

		this.analyticsEvents.on("onDurationChange", {
			duration: this.duration,
			previousDuration: 0,
		});
		this.announcedDuration = this.duration;
	};

	onProgress = (data: OnProgressData) => {
		const positionMs = data.currentTime * 1000;
		const durationMs = data.seekableDuration * 1000;

		// Gate ad/media: durante un break el progreso del Video nativo se refiere al ad
		// (o queda congelado en el contenido); en ningún caso debe propagarse a los plugins
		// de analytics como progreso de contenido. AdEventsHandler.handleAdProgress emite
		// onAdProgress por su propio canal con datos reales del clip de anuncio.
		const isAdActive = this.adHandler.getIsAdPlaying();
		const isAdBreakOpen = this.adHandler.getCurrentAdBreakId() !== undefined;

		this.playbackHandler.handleProgress(
			data,
			positionMs,
			durationMs,
			isAdActive,
			isAdBreakOpen
		);

		// Actualizar posición interna sólo si NO estamos en ad — durante un break el
		// `data.currentTime` no refleja la posición del contenido.
		if (!isAdActive) {
			this.currentPosition = positionMs;
			if (durationMs > this.duration) {
				this.duration = durationMs;
			}
		}

		this.flushPendingContentPlay();
	};

	onPlaybackStateChanged = (data: OnPlaybackStateChangedData) => {
		this.playbackHandler.handlePlaybackStateChange(data, this.isPlaying);
		if (data.isPlaying && !this.isPlaying) {
			// Ese onPlay ha salido para todos, tambien para los tardios pendientes.
			this.pendingContentPlay = [];
		}
		this.isPlaying = data.isPlaying;
	};

	onBuffer = (data: OnBufferData) => {
		this.playbackHandler.handleBuffer(data, this.isBuffering);
		this.isBuffering = data.isBuffering;
	};

	onSeek = (data: OnSeekData) => {
		this.playbackHandler.handleSeek(data, this.currentPosition);
		this.currentPosition = data.currentTime * 1000;
	};

	onPlaybackRateChange = (data: OnPlaybackRateChangeData) => {
		this.analyticsEvents.on("onPlaybackRateChange", {
			rate: data.playbackRate,
			previousRate: this.currentPlaybackRate,
		});
		this.currentPlaybackRate = data.playbackRate;
	};

	onVolumeChange = (data: OnVolumeChangeData) => {
		this.trackHandler.handleVolumeChange(data, this.currentVolume, this.isMuted);
		this.currentVolume = data.volume;
		this.isMuted = data.volume === 0;
	};

	onEnd = () => {
		this.analyticsEvents.on("onEnd", undefined);
		this.isPlaying = false;
		this.isSessionActive = false;
		this.pendingContentPlay = [];
	};

	onError = (data: OnVideoErrorData) => {
		this.errorHandler.handleError(data);
	};

	onReceiveAdEvent = (data: OnReceiveAdEventData) => {
		this.adHandler.handleAdEvent(data);
	};

	onAudioTracks = (data: OnAudioTracksData) => {
		this.trackHandler.handleAudioTracks(data);
	};

	onTextTracks = (data: OnTextTracksData) => {
		this.trackHandler.handleTextTracks(data);
	};

	onVideoTracks = (data: OnVideoTracksData) => {
		this.qualityHandler.handleVideoTracks(data);
	};

	onBandwidthUpdate = (data: OnBandwidthUpdateData) => {
		this.qualityHandler.handleBandwidthUpdate(data);
	};

	onPlaybackMetrics = (data: OnPlaybackMetricsData) => {
		this.qualityHandler.handlePlaybackMetrics(data);
	};

	onAspectRatio = (data: OnVideoAspectRatioData) => {
		this.qualityHandler.handleAspectRatio(data);
	};

	onTimedMetadata = (data: OnTimedMetadataData) => {
		this.metadataHandler.handleTimedMetadata(data);
	};

	onReadyForDisplay = () => {
		// El contenido está listo para mostrar
		this.analyticsEvents.on("onBufferStop", undefined);
	};

	/*
	 * Plugins tardios (PLAYER-580)
	 */

	// Un corte abierto cuenta aunque no suene ningun anuncio: entre dos anuncios
	// del pod, o antes del primero, el contenido sigue parado.
	private isAdInProgress = () =>
		this.adHandler.getIsAdPlaying() || this.adHandler.getCurrentAdBreakId() !== undefined;

	// El contenido ha vuelto tras el anuncio y su tick ya ha salido para todos: los
	// plugins que llegaron durante el anuncio arrancan ahora, desde esa posicion.
	private flushPendingContentPlay = () => {
		if (this.pendingContentPlay.length === 0 || !this.isPlaying || this.isAdInProgress()) {
			return;
		}
		const plugins = this.pendingContentPlay;
		this.pendingContentPlay = [];
		plugins.forEach(this.startLatePlugin);
	};

	// El onPlay de un plugin tardio y, si el contenido esta rebufferizando, el
	// onBufferStart que los demas ya recibieron.
	private startLatePlugin = (plugin: AnalyticsPluginV2) => {
		sendToPlugin(plugin, "onPlay", undefined);
		if (this.isBuffering) {
			sendToPlugin(plugin, "onBufferStart", undefined);
		}
	};

	/*
	 * Métodos de estado de aplicación
	 *
	 */

	onApplicationForeground = () => {
		this.analyticsEvents.on("onApplicationForeground", undefined);
	};

	onApplicationBackground = () => {
		this.analyticsEvents.on("onApplicationBackground", undefined);
	};

	onApplicationActive = () => {
		this.analyticsEvents.on("onApplicationActive", undefined);
	};

	onApplicationInactive = () => {
		this.analyticsEvents.on("onApplicationInactive", undefined);
	};

	/*
	 * Getters para acceso al estado interno
	 *
	 */

	getCurrentPosition = () => this.currentPosition;
	getDuration = () => this.duration;
	getIsPlaying = () => this.isPlaying;
	getIsBuffering = () => this.isBuffering;
	getCurrentPlaybackRate = () => this.currentPlaybackRate;
	getCurrentVolume = () => this.currentVolume;
	getIsMuted = () => this.isMuted;

	/*
	 * Limpieza
	 *
	 */

	destroy = () => {
		this.isSessionActive = false;
		this.pendingContentPlay = [];
		this.adHandler?.destroy();
		this.analyticsEvents.destroy();
	};
}
