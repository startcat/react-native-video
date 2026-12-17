/*
 *  Player Logical Props
 *
 */

import { type PlayerAnalyticsPlugin } from "@overon/react-native-overon-player-analytics-plugins";
import { PlayerContext } from "../core/context";
import { type LoggerConfigBasic } from "../features/logger/types";
import * as Enums from "./enums";

import {
	type IBasicProgram,
	type IInnerPlayerEvents,
	type IPlayerHooks,
	type ITimeMarkers,
	type IYoubora,
	type SliderValues,
} from "./index";

export interface IPlayerLiveValues {
	playbackType: Enums.DVR_PLAYBACK_TYPE;
	currentProgram?: IBasicProgram | null;
	currentRealTime?: number;
	isLiveEdgePosition?: boolean;
	multiSession?: boolean;
	forcedDvrWindowMinutes?: number;
}

export interface IPlayerMetadata {
	id: number | string;
	slug: string;
	title: string;
	subtitle?: string;
	description?: string;
	poster?: string;
	squaredPoster?: string;
	raw?: any;
	artist?: string;
}

export interface IPlayerInitialState {
	startPosition: number;
	duration?: number;
	isPaused?: boolean;
	isMuted?: boolean;
	volume?: number;
	/** Velocidad con la que empieza el vídeo (PLAYER-603); sin ella, 1. */
	speedRate?: number;
	/**
	 * Calidad con la que empieza el vídeo: el `index` de la opción del menú (PLAYER-603).
	 * Se aplica al cargar el contenido; sin ella, o con -1, la automática.
	 */
	videoIndex?: number;
}
export interface IPlayerProgress {
	currentTime?: number;
	duration?: number;
	isBuffering?: boolean;
	isContentLoaded?: boolean;
	isChangingSource?: boolean;
	isPaused?: boolean;
	isLive?: boolean;
	isDVR?: boolean;
	/**
	 * Cast, live with DVR: the player joins what the receiver is already playing
	 * (reopening it, or a connection that comes back), so it stays where the user
	 * left it instead of seeking to the live edge. Ignored at the very start of
	 * the window, where a fresh load begins. Default: seek to the live edge.
	 */
	keepCastPosition?: boolean;
	/**
	 * Cast, live: ask the receiver to start after the end of the window, so it
	 * goes to the live edge and skips its entry ad break. Meant for resending a
	 * live whose entry ad failed. Default: the receiver picks where to start, and
	 * plays the ad.
	 */
	castSkipLiveEntryAd?: boolean;
	isMuted?: boolean;
	volume?: number;
	hasNext?: boolean;
	hasPrev?: boolean;
	type?: Enums.STREAM_TYPE;
	mediaType?: Enums.MEDIA_TYPE;
	sliderValues?: SliderValues;
	liveValues?: IPlayerLiveValues;
	currentProgram?: IBasicProgram | null;
}

export interface IPlayerAnalytics {
	youbora?: IYoubora;
}

export interface IPlayerAds {
	/**
	 * VAST/VMAP ad tag URL for the IMA SDK.
	 *
	 * It can also be a `data:` URI (RFC 2397) carrying the VAST or VMAP
	 * response inline, e.g. a VMAP built by the app from several ad breaks:
	 * `data:application/xml;base64,<base64>` or
	 * `data:application/xml,<encodeURIComponent(xml)>`. The text must be
	 * UTF-8. On iOS it is passed to IMA as `adsResponse`; on Android media3
	 * reads it (non-base64 URIs are re-encoded as base64 first). The ad tag
	 * URLs inside the VMAP are still requested by IMA. If the URI cannot be
	 * decoded, the content plays without ads on both platforms.
	 *
	 * Cast flavours do not send a `data:` URI to the receiver (it would go
	 * whole in the LOAD message, capped at 64 KB): on Cast it plays without
	 * ads.
	 */
	adTagUrl?: string;
	/**
	 * BCP-47 language code for the IMA SDK UI (e.g. "es", "eu", "en").
	 *
	 * Forces the language of the IMA-rendered ad UI (countdown, "Skip Ad"
	 * button label, "Learn More" CTA, "Advertisement" tag, AdChoices
	 * tooltip, error messages) regardless of the device locale.
	 *
	 * NOTE: IMA only supports a finite set of languages. Passing a code
	 * that is not in the supported list will silently fall back to the
	 * SDK default. Euskera (`eu`) is NOT supported by the IMA SDK — use
	 * `es` if you want the ad UI in Spanish on Basque devices.
	 *
	 * When omitted, iOS falls back to the device preferred language and
	 * Android falls back to the default `ImaSdkSettings` locale. This
	 * preserves the legacy behaviour for existing consumers.
	 *
	 * The value is read once when the IMA ads loader is created. Changing
	 * it on a player that is already playing an ad will NOT apply to the
	 * current ad — only to subsequent ad requests.
	 *
	 * Only applies to local playback. Ignored by cast flavours.
	 */
	language?: string;

	/**
	 * Maximum time, in milliseconds, for IMA to load a VAST response: the ad
	 * tag request and every wrapper (also the ad tags inside an inline VMAP).
	 *
	 * - iOS: `IMAAdsRequest.vastLoadTimeout`.
	 * - Android: `ImaAdsLoader.Builder.setVastLoadTimeoutMs`.
	 *
	 * Only finite values greater than 0 are used; otherwise the IMA default
	 * applies. On Android it is read when the ads loader is created, together
	 * with the player, so a change only applies once the player is recreated
	 * (as with `language`). On iOS it is read for each ad request, so a
	 * change applies to the next source.
	 *
	 * Only applies to local playback. Ignored by cast flavours.
	 */
	vastLoadTimeoutMs?: number;

	/**
	 * Maximum time, in milliseconds, for IMA to load an ad media file. When it
	 * runs out, IMA skips that ad and moves on to the next one in the pod, if
	 * any (IMA default: 8 s).
	 *
	 * - iOS: `IMAAdsRenderingSettings.loadVideoTimeout` (converted to seconds).
	 * - Android: `ImaAdsLoader.Builder.setMediaLoadTimeoutMs`.
	 *
	 * Only finite values greater than 0 are used; otherwise the IMA default
	 * applies. On Android it is read when the ads loader is created, together
	 * with the player, so a change only applies once the player is recreated
	 * (as with `language`). On iOS it is read when the ads manager is
	 * created, so a change applies to the next source.
	 *
	 * Only applies to local playback. Ignored by cast flavours.
	 */
	mediaLoadTimeoutMs?: number;

	/**
	 * iOS only. Discards every IMA ad break (pre, mid and post-roll) while the
	 * output route is AirPlay, and the content keeps playing on the TV. IMA
	 * plays ads in its own player: when the ad ends, the Apple TV closes the
	 * connection and the content goes back to the device (PLAYER-606).
	 *
	 * It is checked for each break, so connecting or leaving AirPlay halfway
	 * applies to the following ones. A discarded break emits no ad events.
	 * An AirPlay speaker also counts. Default: false.
	 */
	skipOnExternalPlayback?: boolean;

	/**
	 * VMAP mid-rolls with the editorial rules of the EITB web player (EITB-2119): which break plays after a
	 * seek, none at or before the start position, and the pending ones in `sliderValues.midrollMarks`.
	 * `allowed: false` (live, short contents) drops every mid-roll but keeps the pre-roll and the post-roll.
	 * Omitted: IMA plays the breaks on its own, as before.
	 */
	midrolls?: { allowed: boolean };

	// Cast skip-ad — populated by the cast flavour, ignored by the normal flavour.
	/** True while a Chromecast ad break is playing on the receiver. */
	isPlayingAd?: boolean;
	/** True when the user can skip the current ad clip. */
	canSkipAd?: boolean;
	/** Seconds until the current ad becomes skippable. Null when unknown (fallback path). */
	secondsUntilSkippable?: number | null;
	/** Lite resolved info for the currently playing ad clip on cast. */
	currentAdBreakClip?: {
		adBreakClipId: string;
		title?: string | null;
		duration: number;
		whenSkippable?: number | null;
	} | null;
	/** Invoked by the SkipAdButton to request skip via Cast SDK. */
	onSkipAd?: () => Promise<boolean>;
	/**
	 * Custom labels for the skip-ad button on cast. When omitted, falls back
	 * to the player's internal Spanish strings ("Saltar en {seconds}" /
	 * "Saltar anuncio"). The `countdown` template MUST contain `{seconds}` —
	 * it gets replaced at render time with the integer countdown value.
	 *
	 * Pass these from the host app to localize without forking the player:
	 *
	 *   playerAds={{ ...,
	 *     skipAdLabels: { countdown: "Skip in {seconds}", action: "Skip Ad" }
	 *   }}
	 */
	skipAdLabels?: {
		countdown?: string;
		action?: string;
	};
}

export interface IPlayerTimeMarkers {
	timeMarkers?: Array<ITimeMarkers>;
}

export interface ICommonPlayerProps {
	playerContext?: PlayerContext;
	playerMetadata?: IPlayerMetadata;
	playerProgress?: IPlayerProgress;
	playerAnalytics?: IPlayerAnalytics;
	playerTimeMarkers?: IPlayerTimeMarkers;
	playerAds?: IPlayerAds;
}

export interface IPlayerFeatures {
	analyticsConfig?: PlayerAnalyticsPlugin[];
	// OS-level Picture-in-Picture (PLAYER-377): auto-enter on background + PiP button in the controls overlay
	pictureInPicture?: boolean;
	/**
	 * Background playback. Cuando es `true`, el player sigue reproduciendo (audio)
	 * al pasar la app a background o quedar inactiva, publicando el foreground
	 * service + MediaSession/notificación multimedia. Activa `playInBackground` y
	 * `playWhenInactive` en la capa `<Video>`.
	 *
	 * Por defecto (`false`/omitido) el background sólo se activa con AirPlay
	 * conectado (comportamiento histórico). Actívalo para: reproducción de audio
	 * de fondo, controles del widget multimedia, y hand-off a Cast en Android
	 * (el output switcher del sistema requiere una MediaSession activa).
	 */
	backgroundPlayback?: boolean;
	/**
	 * Milisegundos de inactividad tras los cuales los controles se ocultan
	 * automáticamente. Por defecto 5000 ms. Configurable por la app anfitriona sin
	 * forkear el player, p. ej. `features={{ hideControlsDelay: 8000 }}`. No afecta
	 * cuando los controles están fijados (AirPlay/alwaysVisible).
	 */
	hideControlsDelay?: number;
}

export interface IPlayerLogger {
	core?: LoggerConfigBasic;
	progressManager?: LoggerConfigBasic;
	cast?: LoggerConfigBasic;
	ads?: LoggerConfigBasic;
	analytics?: LoggerConfigBasic;
	offline?: LoggerConfigBasic;
	timeMarkers?: LoggerConfigBasic;
	tudum?: LoggerConfigBasic;
}

export interface ICommonFlavourProps {
	// Initial State
	initialState?: IPlayerInitialState;

	// Hooks
	hooks?: IPlayerHooks;

	// Events
	events: IInnerPlayerEvents;

	// Player Features
	features?: IPlayerFeatures;

	// Player Logger
	logger?: IPlayerLogger;
}
