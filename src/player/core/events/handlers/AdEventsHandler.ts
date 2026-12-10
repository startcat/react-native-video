/*
 *  Handler específico para eventos de anuncios
 *
 */

import {
	PlayerAnalyticsEvents,
	type AdBeginParams,
	type AdBreakBeginParams,
} from "@overon/react-native-overon-player-analytics-plugins";

import type { OnReceiveAdEventData } from "../../../../types/events";

/*
 * PLAYER-585: eventos que analytics-plugins añade en la 1.2.0. Las apps compilan
 * src/ del fork con su propia versión de analytics-plugins (hoy 1.0.x), cuyo
 * EventMap no los tiene; por eso el fork los declara aquí y los emite con un `on`
 * ampliado, en vez de con el EventMap de la 1.2.0. El despachador los pasa tal
 * cual a los plugins, y los que no los conocen los ignoran.
 */
export interface AdErrorEventParams {
	adId?: string;
	adBreakId?: string;
	/** Código de IMA: el número, el mismo en Android e iOS (p. ej. "402"). */
	errorCode?: string;
	errorMessage?: string;
	errorType?: "load" | "play" | "other";
	/** ERROR del SDK: el anuncio o el corte no siguen. LOG y AD_BREAK_FETCH_ERROR no lo son. */
	fatal?: boolean;
}

export interface AdClickEventParams {
	adId?: string;
	url?: string;
}

type ExtraAdEvents = {
	onAdError: AdErrorEventParams;
	onAdClick: AdClickEventParams;
};

// El pod de IMA (AdPodInfo) tal como lo manda el nativo, en cadenas (Android) o números (iOS).
type PodInfo = { podIndex?: unknown; timeOffset?: unknown; totalAds?: unknown };

// Un LOG adLoadError y el AD_BREAK_FETCH_ERROR del mismo fallo llegan seguidos (Android),
// en cualquier orden. El LOG manda: lleva el código (1009 es el sin relleno, que Youbora no
// cuenta como error); el AD_BREAK_FETCH_ERROR solo sale si no llega su LOG en este tiempo.
const NON_FATAL_LOAD_ERROR_DEDUP_MS = 1000;

// Cadencia mínima entre ticks de onAdProgress emitidos a los plugins (ms).
// Compensa la diferencia entre iOS (~4/s) y Android (~5-10/s) y se alinea con
// la cadencia natural de onProgress del contenido en este repo.
const AD_PROGRESS_THROTTLE_MS = 250;

export class AdEventsHandler {
	private analyticsEvents: PlayerAnalyticsEvents;
	private currentAdId?: string;
	private currentAdBreakId?: string;
	// true cuando el break lo hemos abierto nosotros (IMA client-side) y no el
	// SDK (AD_BREAK_STARTED, solo DAI). Solo esos se cierran en CONTENT_RESUME.
	private adBreakSynthesized = false;
	private adBreakSeq = 0;
	private adStartTime?: number;
	private isAdPlaying = false;
	private isAdPaused = false;
	private lastAdProgressTickTs = 0;
	private currentAdDurationMs?: number;
	private currentAdType?: "preroll" | "midroll" | "postroll";
	// Lo que recibieron los plugins al abrirse el corte y al empezar el anuncio
	// en curso. Un plugin que llega en mitad los recibe al ponerse al día, para
	// que los End que le lleguen después no le queden huérfanos (PLAYER-580).
	private currentAdBreakBegin?: AdBreakBeginParams;
	private currentAdBegin?: AdBeginParams;
	// PLAYER-585: el pod del último LOADED llegado con el corte cerrado. En iOS,
	// CONTENT_PAUSE_REQUESTED llega sin datos y el corte sale de aquí.
	private loadedPod?: PodInfo;
	// Último LOG de error de carga, y el AD_BREAK_FETCH_ERROR a la espera de su LOG.
	private lastNonFatalLoadErrorTs = 0;
	private pendingFetchError?: ReturnType<typeof setTimeout>;

	constructor(analyticsEvents: PlayerAnalyticsEvents) {
		this.analyticsEvents = analyticsEvents;
	}

	handleAdEvent = (data: OnReceiveAdEventData) => {
		switch (data.event) {
			case "STARTED":
				this.handleAdStarted(data);
				break;

			case "COMPLETED":
				this.handleAdCompleted();
				break;

			case "SKIPPED":
				this.handleAdSkipped();
				break;

			case "PAUSED":
				this.handleAdPaused();
				break;

			case "RESUMED":
				this.handleAdResumed();
				break;

			case "ERROR":
				this.handleAdError(data);
				break;

			case "LOG":
				this.handleAdLog(data);
				break;

			case "AD_BREAK_FETCH_ERROR":
				this.handleAdBreakFetchError();
				break;

			case "AD_BREAK_STARTED":
				this.handleAdBreakStarted(data);
				break;

			case "AD_BREAK_ENDED":
				this.handleAdBreakEnded();
				break;

			case "ALL_ADS_COMPLETED":
				this.handleAllAdsCompleted();
				break;

			case "CONTENT_PAUSE_REQUESTED":
				// El contenido se pausa para dar paso a un pod: en IMA client-side
				// es el unico aviso de que empieza un ad break (EITB-1702).
				this.openSyntheticAdBreak(data);
				break;

			case "CONTENT_RESUME_REQUESTED":
				this.handleContentResumeRequested();
				break;

			case "FIRST_QUARTILE":
			case "MIDPOINT":
			case "THIRD_QUARTILE":
			case "AD_PROGRESS":
				this.handleAdProgress(data);
				break;

			// Android manda el nombre de IMA (CLICKED); iOS lo traduce a CLICK.
			case "CLICK":
			case "CLICKED":
				this.handleAdClick(data);
				break;

			case "LOADED":
				this.handleAdLoaded(data);
				break;

			case "IMPRESSION":
				this.handleAdImpression(data);
				break;

			// Android-only eventos informativos que no requieren acción. TAPPED es el
			// toque en el área del anuncio, no el clic de salida (PLAYER-585).
			case "AD_BUFFERING":
			case "AD_CAN_PLAY":
			case "AD_METADATA":
			case "DURATION_CHANGE":
			case "INTERACTION":
			case "LINEAR_CHANGED":
			case "SKIPPABLE_STATE_CHANGED":
			case "TAPPED":
			case "USER_CLOSE":
			case "VIDEO_CLICKED":
			case "VIDEO_ICON_CLICKED":
			case "VOLUME_CHANGED":
			case "VOLUME_MUTED":
			// iOS-only eventos informativos
			// eslint-disable-next-line no-fallthrough
			case "AD_PERIOD_ENDED":
			case "AD_PERIOD_STARTED":
			case "AD_BREAK_READY":
			case "CUEPOINTS_CHANGED":
			case "STREAM_LOADED":
			case "UNKNOWN":
				// Eventos informativos - no requieren acción, solo log en debug
				break;

			default:
				// Solo log warning para eventos desconocidos, no lanzar error
				console.warn(`[AdEventsHandler] Unknown ad event: ${data.event}`);
		}
	};

	private handleAdStarted = (data: OnReceiveAdEventData) => {
		// Red de seguridad: si no hubo CONTENT_PAUSE_REQUESTED (o llego sin
		// abrir break), el primer anuncio abre el break el mismo.
		this.openSyntheticAdBreak(data);
		this.isAdPlaying = true;
		this.isAdPaused = false;
		this.adStartTime = Date.now();
		this.lastAdProgressTickTs = 0;
		this.currentAdId = this.extractAdId(data);
		this.currentAdDurationMs = this.extractAdDuration(data);
		this.currentAdType = this.extractAdType(data);

		this.currentAdBegin = {
			adId: this.currentAdId,
			adDuration: this.currentAdDurationMs,
			adPosition: this.extractAdPosition(data),
			adType: this.currentAdType,
		};
		this.analyticsEvents.on("onAdBegin", this.currentAdBegin);
	};

	private handleAdCompleted = () => {
		this.analyticsEvents.on("onAdEnd", {
			adId: this.currentAdId,
			completed: true,
		});

		this.resetAdState();
	};

	private handleAdSkipped = () => {
		const skipPosition = this.adStartTime ? Date.now() - this.adStartTime : undefined;

		this.analyticsEvents.on("onAdSkip", {
			adId: this.currentAdId,
			skipPosition,
		});

		this.analyticsEvents.on("onAdEnd", {
			adId: this.currentAdId,
			completed: false,
		});

		this.resetAdState();
	};

	private handleAdPaused = () => {
		this.isAdPaused = true;
		this.analyticsEvents.on("onAdPause", {
			adId: this.currentAdId,
		});
	};

	private handleAdResumed = () => {
		this.isAdPaused = false;
		this.analyticsEvents.on("onAdResume", {
			adId: this.currentAdId,
		});
	};

	/*
	 * PLAYER-585: un ERROR del SDK es fatal para el anuncio y el corte. Primero el
	 * error, después el fin del anuncio si estaba sonando (sin él, el plugin cerraría
	 * un anuncio que no empezó) y al final el cierre del corte, como pide la spec de
	 * player-ads (P8). El flavour ya vuelve al contenido con ERROR; si después llega
	 * CONTENT_RESUME_REQUESTED, el corte ya está cerrado y no se repite.
	 */
	private handleAdError = (data: OnReceiveAdEventData) => {
		const adInProgress = this.isAdPlaying;
		const adId = adInProgress ? this.currentAdId : undefined;
		const raw = (data.data ?? {}) as Record<string, unknown>;

		this.emitExtra(
			"onAdError",
			this.withoutUndefined({
				adId,
				adBreakId: this.currentAdBreakId,
				errorCode: this.toErrorCode(raw.codeNumber) ?? this.toErrorCode(raw.code),
				errorMessage: this.toText(raw.message),
				errorType: this.toErrorType(raw.type),
				fatal: true,
			})
		);

		if (adInProgress) {
			this.analyticsEvents.on("onAdEnd", {
				adId,
				completed: false,
			});
		}

		this.resetAdState();
		this.closeAdBreakAfterError();
		// El pod de un LOADED anterior al error no es el del corte siguiente.
		this.loadedPod = undefined;
	};

	/*
	 * PLAYER-585: con VMAP, IMA da los fallos de un corte o de un anuncio del pod como
	 * LOG (Android: adData plano; iOS: dentro de logData) y sigue con lo siguiente.
	 * No es fatal: no se cierra nada.
	 */
	private handleAdLog = (data: OnReceiveAdEventData) => {
		const raw = (data.data ?? {}) as Record<string, unknown>;
		const log = (raw.logData && typeof raw.logData === "object" ? raw.logData : raw) as Record<
			string,
			unknown
		>;
		const type = this.toText(log.type);
		const errorCode = this.toErrorCode(log.errorCode);
		const isError = errorCode !== undefined || (type !== undefined && /error/i.test(type));
		if (!isError) {
			return;
		}
		let errorType: AdErrorEventParams["errorType"] = "other";
		if (type && /load/i.test(type)) {
			errorType = "load";
		} else if (type && /play/i.test(type)) {
			errorType = "play";
		}
		this.emitNonFatalError({
			errorCode,
			errorMessage: this.toText(log.errorMessage),
			errorType,
		});
	};

	// PLAYER-585: Android, un corte del VMAP que no se pudo pedir. IMA no da número.
	// Si su LOG ya llegó, sobra; si no, espera a que llegue (y lo sustituya) antes de salir.
	private handleAdBreakFetchError = () => {
		if (Date.now() - this.lastNonFatalLoadErrorTs < NON_FATAL_LOAD_ERROR_DEDUP_MS) {
			return;
		}
		this.cancelPendingFetchError();
		const params = this.nonFatalParams({
			errorCode: "AD_BREAK_FETCH_ERROR",
			errorMessage: "Ad break fetch error",
			errorType: "load",
		});
		this.pendingFetchError = setTimeout(() => {
			this.pendingFetchError = undefined;
			this.emitExtra("onAdError", params);
		}, NON_FATAL_LOAD_ERROR_DEDUP_MS);
	};

	private cancelPendingFetchError = () => {
		if (this.pendingFetchError !== undefined) {
			clearTimeout(this.pendingFetchError);
			this.pendingFetchError = undefined;
		}
	};

	private emitNonFatalError = (
		error: Omit<AdErrorEventParams, "fatal" | "adId" | "adBreakId">
	) => {
		if (error.errorType === "load") {
			const now = Date.now();
			const repeated = now - this.lastNonFatalLoadErrorTs < NON_FATAL_LOAD_ERROR_DEDUP_MS;
			this.lastNonFatalLoadErrorTs = now;
			// El LOG sustituye al AD_BREAK_FETCH_ERROR del mismo fallo que esperaba.
			this.cancelPendingFetchError();
			if (repeated) {
				return;
			}
		}
		this.emitExtra("onAdError", this.nonFatalParams(error));
	};

	private nonFatalParams = (
		error: Omit<AdErrorEventParams, "fatal" | "adId" | "adBreakId">
	): AdErrorEventParams =>
		this.withoutUndefined({
			adId: this.isAdPlaying ? this.currentAdId : undefined,
			adBreakId: this.currentAdBreakId,
			...error,
			fatal: false,
		});

	private closeAdBreakAfterError = () => {
		if (!this.currentAdBreakId) {
			return;
		}
		this.analyticsEvents.on("onAdBreakEnd", {
			adBreakId: this.currentAdBreakId,
		});
		this.currentAdBreakId = undefined;
		this.currentAdBreakBegin = undefined;
		this.adBreakSynthesized = false;
	};

	private emitExtra = <E extends keyof ExtraAdEvents>(event: E, payload: ExtraAdEvents[E]) => {
		const on = this.analyticsEvents.on as unknown as (e: E, p: ExtraAdEvents[E]) => void;
		on.call(this.analyticsEvents, event, payload);
	};

	private withoutUndefined = <T extends object>(params: T): T => {
		const out: Record<string, unknown> = {};
		for (const [k, v] of Object.entries(params)) {
			if (v !== undefined) {
				out[k] = v;
			}
		}
		return out as T;
	};

	// El número de IMA como texto ("402"); si no es número, el texto tal cual
	// (el nombre del enum de Android cuando no llega codeNumber).
	private toErrorCode = (value: unknown): string | undefined => {
		if (value === undefined || value === null || value === "") {
			return undefined;
		}
		const n = Number(value);
		if (Number.isFinite(n)) {
			return String(n);
		}
		return typeof value === "string" ? value : undefined;
	};

	private toText = (value: unknown): string | undefined =>
		typeof value === "string" && value.length > 0 ? value : undefined;

	// Android: "LOAD"/"PLAY". iOS: IMAErrorType (1 carga, 2 reproducción).
	private toErrorType = (value: unknown): "load" | "play" | "other" => {
		const v = String(value ?? "").toUpperCase();
		if (v === "LOAD" || v === "1") {
			return "load";
		}
		if (v === "PLAY" || v === "2") {
			return "play";
		}
		return "other";
	};

	private resetAdState = () => {
		this.isAdPlaying = false;
		this.isAdPaused = false;
		this.currentAdId = undefined;
		this.adStartTime = undefined;
		this.lastAdProgressTickTs = 0;
		this.currentAdDurationMs = undefined;
		this.currentAdType = undefined;
		this.currentAdBegin = undefined;
	};

	private handleAdBreakStarted = (data: OnReceiveAdEventData) => {
		this.currentAdBreakId = this.extractAdBreakId(data);
		this.adBreakSynthesized = false;

		this.currentAdBreakBegin = {
			adBreakId: this.currentAdBreakId,
			adCount: this.extractAdCount(data),
			adBreakPosition: this.extractAdBreakPosition(data),
		};
		this.analyticsEvents.on("onAdBreakBegin", this.currentAdBreakBegin);
	};

	private handleAdBreakEnded = () => {
		// PLAYER-585: si un ERROR ya cerró el corte, no se cierra otra vez.
		if (this.currentAdBreakId) {
			this.analyticsEvents.on("onAdBreakEnd", {
				adBreakId: this.currentAdBreakId,
			});
		}

		this.currentAdBreakId = undefined;
		this.currentAdBreakBegin = undefined;
		this.adBreakSynthesized = false;
		// Fix: el flag isAdPlaying se quedaba colgado si AD_BREAK_ENDED llegaba
		// sin un COMPLETED previo (caso conocido en streams DAI/SSAI). Asegurar
		// reset aquí para que el gate del adapter se libere correctamente.
		this.resetAdState();
	};

	private handleAllAdsCompleted = () => {
		if (this.currentAdBreakId) {
			this.analyticsEvents.on("onAdBreakEnd", {
				adBreakId: this.currentAdBreakId,
			});
		}

		this.currentAdBreakId = undefined;
		this.currentAdBreakBegin = undefined;
		this.adBreakSynthesized = false;
		this.resetAdState();
	};

	private handleContentResumeRequested = () => {
		// El pod ha terminado: cerrar el break sintetizado ANTES de avisar de la
		// reanudacion, para que los plugins vean adBreakEnd -> play en ese orden.
		this.closeSyntheticAdBreak();
		this.analyticsEvents.on("onContentResume", undefined);
	};

	/*
	 * Ad break sintetizado (IMA client-side, EITB-1702)
	 *
	 * El SDK de IMA solo emite AD_BREAK_STARTED / AD_BREAK_ENDED en DAI. En
	 * client-side el pod se delimita con CONTENT_PAUSE_REQUESTED y
	 * CONTENT_RESUME_REQUESTED, asi que sin esto ningun plugin recibia
	 * onAdBreakBegin/onAdBreakEnd — y Adobe, sin esos "bookends", descarta los
	 * adStart/adComplete y cuenta el anuncio como contenido.
	 */

	private openSyntheticAdBreak = (data?: OnReceiveAdEventData) => {
		if (this.currentAdBreakId) {
			return;
		}
		this.adBreakSeq += 1;
		this.currentAdBreakId = `adbreak_${Date.now()}_${this.adBreakSeq}`;
		this.adBreakSynthesized = true;

		// PLAYER-585: si el evento no trae el pod (iOS), el del último LOADED.
		const podSource = this.podSourceFor(data);
		this.loadedPod = undefined;

		this.currentAdBreakBegin = {
			adBreakId: this.currentAdBreakId,
			adCount: podSource ? this.extractAdCount(podSource) : undefined,
			adBreakPosition: podSource ? this.extractAdBreakPosition(podSource) : undefined,
		};
		this.analyticsEvents.on("onAdBreakBegin", this.currentAdBreakBegin);
	};

	private closeSyntheticAdBreak = () => {
		if (!this.currentAdBreakId || !this.adBreakSynthesized) {
			return;
		}
		this.analyticsEvents.on("onAdBreakEnd", {
			adBreakId: this.currentAdBreakId,
		});
		this.currentAdBreakId = undefined;
		this.currentAdBreakBegin = undefined;
		this.adBreakSynthesized = false;
	};

	private handleAdProgress = (data: OnReceiveAdEventData) => {
		// Quartiles: log informativo, no emisión propia (los plugins ya tienen
		// resolución sub-quartil vía onAdProgress).
		if (data.event !== "AD_PROGRESS") {
			console.log(`[AdEventsHandler] Ad progress: ${data.event}`);
			return;
		}

		// Suspender la emisión durante pausas del anuncio. El plugin tiene
		// onAdPause/onAdResume para medir pausa; onAdProgress significa
		// "el reloj del anuncio avanzó".
		if (this.isAdPaused) {
			return;
		}

		// Throttle: garantizar al menos AD_PROGRESS_THROTTLE_MS entre emisiones,
		// independientemente de la cadencia nativa (iOS ~4/s, Android ~5-10/s).
		const now = Date.now();
		if (now - this.lastAdProgressTickTs < AD_PROGRESS_THROTTLE_MS) {
			return;
		}
		this.lastAdProgressTickTs = now;

		const positionMs = this.extractAdProgressPositionMs(data);
		const durationMs = this.extractAdProgressDurationMs(data);

		// Sin duración no podemos calcular percentageWatched de forma estable;
		// emitimos igualmente el evento con duration=0 para que el plugin
		// reciba el tick. percentageWatched queda en 0.
		const percentageWatched =
			durationMs > 0 ? Math.min(100, (positionMs / durationMs) * 100) : 0;

		this.analyticsEvents.on("onAdProgress", {
			adId: this.currentAdId,
			adBreakId: this.currentAdBreakId,
			adType: this.currentAdType,
			position: positionMs,
			duration: durationMs,
			percentageWatched,
		});
	};

	// PLAYER-585: el clic de salida («Más información»). IMA no da la URL.
	private handleAdClick = (data: OnReceiveAdEventData) => {
		console.log(`[AdEventsHandler] Ad clicked: ${data.event}`);
		this.emitExtra("onAdClick", this.withoutUndefined({ adId: this.currentAdId }));
	};

	private handleAdLoaded = (data: OnReceiveAdEventData) => {
		console.log(`[AdEventsHandler] Ad loaded: ${data.event}`);
		if (!this.hasPodInfo(data.data)) {
			return;
		}
		// PLAYER-585: con el corte cerrado, se guarda para el CONTENT_PAUSE_REQUESTED
		// sin datos de iOS.
		if (!this.currentAdBreakId) {
			const d = data.data as PodInfo;
			this.loadedPod = {
				podIndex: d.podIndex,
				timeOffset: d.timeOffset,
				totalAds: d.totalAds,
			};
			return;
		}
		// Con el corte abierto suele ser la precarga del anuncio siguiente del mismo
		// pod. Pero si la pausa llegó antes que el LOADED y el corte se abrió sin pod,
		// se completa con este: el onAdBreakBegin ya salió, pero lo ven los plugins
		// que llegan tarde (getCurrentAdBreakBegin, PLAYER-580).
		const begin = this.currentAdBreakBegin;
		if (begin && begin.adCount === undefined && begin.adBreakPosition === undefined) {
			const adCount = this.extractAdCount(data);
			const adBreakPosition = this.extractAdBreakPosition(data);
			this.currentAdBreakBegin = {
				...begin,
				...(adCount !== undefined && { adCount }),
				...(adBreakPosition !== undefined && { adBreakPosition }),
			};
		}
	};

	private hasPodInfo = (raw: unknown): boolean => {
		const d = raw as PodInfo | undefined;
		return d?.podIndex != null || d?.timeOffset != null || d?.totalAds != null;
	};

	private podSourceFor = (data?: OnReceiveAdEventData): OnReceiveAdEventData | undefined => {
		if (data && this.hasPodInfo(data.data)) {
			return data;
		}
		if (this.loadedPod) {
			return {
				event: data?.event ?? "CONTENT_PAUSE_REQUESTED",
				data: { ...((data?.data as object) ?? {}), ...this.loadedPod },
			} as OnReceiveAdEventData;
		}
		return data;
	};

	private handleAdImpression = (data: OnReceiveAdEventData) => {
		console.log(`[AdEventsHandler] Ad impression: ${data.event}`);
	};

	/*
	 * Métodos de utilidad para extraer datos del evento
	 *
	 */

	private extractAdId = (data: OnReceiveAdEventData): string => {
		return (data.data as any)?.adId || `ad_${Date.now()}`;
	};

	private extractAdDuration = (data: OnReceiveAdEventData): number | undefined => {
		// El nativo manda la duracion en segundos, como cadena en Android.
		const seconds = Number((data.data as any)?.duration);
		return Number.isFinite(seconds) && seconds > 0 ? Math.round(seconds * 1000) : undefined;
	};

	private extractAdPosition = (data: OnReceiveAdEventData): number | undefined => {
		return (data.data as any)?.position ? (data.data as any).position * 1000 : undefined;
	};

	private extractAdType = (
		data: OnReceiveAdEventData
	): "preroll" | "midroll" | "postroll" | undefined => {
		const d = data.data as any;
		// IMA AdPodInfo (propagado por el nativo, PLAYER-368). Los valores llegan como
		// string en el mapa del evento. podIndex: 0=pre-roll, -1=post-roll, >0=mid-roll.
		const podIndex = d?.podIndex != null ? Number(d.podIndex) : undefined;
		if (podIndex !== undefined && !Number.isNaN(podIndex)) {
			if (podIndex === 0) {
				return "preroll";
			}
			if (podIndex === -1) {
				return "postroll";
			}
			return "midroll";
		}
		// timeOffset (segundos): 0=pre-roll, <0=post-roll, >0=mid-roll.
		const timeOffset = d?.timeOffset != null ? Number(d.timeOffset) : undefined;
		if (timeOffset !== undefined && !Number.isNaN(timeOffset)) {
			if (timeOffset === 0) {
				return "preroll";
			}
			if (timeOffset < 0) {
				return "postroll";
			}
			return "midroll";
		}
		// Fallback heredado por posición de reproducción (no fiable; último recurso).
		const position = d?.position;
		if (position === 0) {
			return "preroll";
		}
		if (position === -1) {
			return "postroll";
		}
		return "midroll";
	};

	private extractAdBreakId = (data: OnReceiveAdEventData): string => {
		return (data.data as any)?.adBreakId || `adbreak_${Date.now()}`;
	};

	private extractAdCount = (data: OnReceiveAdEventData): number | undefined => {
		// `totalAds` viene del AdPodInfo de IMA (PLAYER-368), como cadena.
		const d = data.data as any;
		const raw = d?.adCount ?? d?.totalAds;
		const n = Number(raw);
		return raw != null && Number.isFinite(n) ? n : undefined;
	};

	private extractAdBreakPosition = (data: OnReceiveAdEventData): number | undefined => {
		// En ms. `adBreakPosition` (s) si alguien lo manda; si no, el `timeOffset`
		// (s) del AdPodInfo. El post-roll va como -1, el convenio de contratos que
		// leen Youbora y Comscore (PLAYER-585): antes se descartaba y NPAW deducía
		// la posición (`pre`).
		const d = data.data as any;
		if (d?.adBreakPosition) {
			return Number(d.adBreakPosition) * 1000;
		}
		const offset = Number(d?.timeOffset);
		if (d?.timeOffset != null && Number.isFinite(offset)) {
			return offset < 0 ? -1 : Math.round(offset * 1000);
		}
		const podIndex = Number(d?.podIndex);
		return d?.podIndex != null && podIndex === -1 ? -1 : undefined;
	};

	/*
	 * Extractors específicos del payload de AD_PROGRESS.
	 *
	 * iOS (RCTIMAAdsManager.swift, delegate adDidProgressToTime:totalTime:):
	 *   { currentTime: number (seconds), duration: number (seconds) }
	 *
	 * Android (ReactExoplayerView.java, onAdEvent AD_PROGRESS):
	 *   { position: string (ms), duration: string (ms) }
	 *
	 * Si el payload nativo no trae los campos (versión antigua de la lib o
	 * fallo del IMA SDK), fallback al timer wallclock + duration cacheada de
	 * STARTED para no perder la emisión.
	 */

	private extractAdProgressPositionMs = (data: OnReceiveAdEventData): number => {
		const raw = data.data as any;
		// iOS: currentTime en segundos (TimeInterval).
		if (typeof raw?.currentTime === "number") {
			return Math.round(raw.currentTime * 1000);
		}
		// Android: position en ms como string.
		if (raw?.position !== undefined) {
			const parsed = Number(raw.position);
			if (Number.isFinite(parsed)) {
				return Math.max(0, Math.round(parsed));
			}
		}
		// Fallback: estimación por wallclock desde STARTED.
		return this.adStartTime ? Date.now() - this.adStartTime : 0;
	};

	private extractAdProgressDurationMs = (data: OnReceiveAdEventData): number => {
		const raw = data.data as any;
		const rawDuration = raw?.duration;
		if (typeof rawDuration === "number") {
			// iOS: duration en segundos.
			return Math.round(rawDuration * 1000);
		}
		if (rawDuration !== undefined) {
			// Android: duration en ms como string.
			const parsed = Number(rawDuration);
			if (Number.isFinite(parsed) && parsed > 0) {
				return Math.round(parsed);
			}
		}
		// Fallback: duración capturada en STARTED.
		return this.currentAdDurationMs ?? 0;
	};

	/*
	 * Getters
	 *
	 */

	getIsAdPlaying = () => this.isAdPlaying;
	getCurrentAdId = () => this.currentAdId;
	// PLAYER-585: al soltar el reproductor, el AD_BREAK_FETCH_ERROR que esperaba su LOG no sale.
	destroy = () => {
		this.cancelPendingFetchError();
	};

	getCurrentAdBreakId = () => this.currentAdBreakId;
	getCurrentAdBreakBegin = () => this.currentAdBreakBegin;
	getCurrentAdBegin = () => this.currentAdBegin;
}
