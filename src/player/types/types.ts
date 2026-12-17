import React, { FunctionComponent } from "react";
import { type SubtitleStyle } from "../../types";

import * as Enums from "./enums";

import {
	type ICommonFlavourProps,
	type ICommonPlayerProps,
	type IPlayerProgress,
	type IPlayerTimeMarkers,
} from "./newTypes";

import { type IInnerPlayerEvents } from "./events";

import { type IPlayerCustomAudioComponents, type IPlayerCustomVideoComponents } from "./components";
import { CONTROL_ACTION } from "./enums";

// Define Headers locally to avoid circular dependency
export type Headers = Record<string, string>;

export interface IDrm {
	type?: Enums.DRM_TYPE;
	licenseServer?: string;
	headers?: Headers;
	contentId?: string;
	certificateUrl?: string;
	base64Certificate?: boolean;
	drmScheme?: string;
	drmMessage?: string; // Token/mensaje DRM requerido por Axinom para descargas offline
}

export type SideloadedSubtitleSelection = {
	index?: number;
	uri?: string;
	language?: string;
	label?: string;
};

export interface ICommonData {
	time?: number;
	duration?: number;
	volume?: number;
	paused?: boolean;
	muted?: boolean;
	audioIndex?: number;
	subtitleIndex?: number | SideloadedSubtitleSelection;
	audioLabel?: string;
	subtitleLabel?: string;
	audioCode?: string;
	subtitleCode?: string;
	playbackRate?: number;
	isPlayingAd?: boolean;
	/** Con `isPlayingAd`: el anuncio es un mid-roll, a mitad del contenido (EITB-2119). */
	isMidroll?: boolean;
}

export interface IPreferencesCommonData {
	volume?: number;
	muted?: boolean;
	audioIndex?: number;
	subtitleIndex?: number;
	audioLabel?: string;
	subtitleLabel?: string;
	audioCode?: string;
	subtitleCode?: string;
	playbackRate?: number;
}

export interface IThumbnailMetadata {
	tileDuration: number;
	thumbnailDuration: number;
	url: string;
	width: number;
	height: number;
	imageWidth: number;
	imageHeight: number;
}

export interface IManifestTextTrack {
	language: string;
	label: string;
	uri: string;
}

export interface IManifest {
	manifestURL: string;
	isExternal?: boolean;
	thumbnailTrackUrl?: string;
	thumbnailMetadata?: IThumbnailMetadata;
	type: Enums.STREAM_FORMAT_TYPE;
	dvr_window_minutes?: number;
	drmConfig?: {
		type: Enums.DRM_TYPE;
		licenseAcquisitionURL: string;
		certificateURL?: string;
		headers?: Record<string, string>;
	};
	textTracks?: Array<IManifestTextTrack>;
}

export interface IThumbnail {
	gridSecond: number;
	url: string;
	x: number;
	y: number;
	width: number;
	height: number;
	imageWidth: number;
	imageHeight: number;
	wrapperWidth: number;
	wrapperHeight: number;
}

export interface IMappedYoubora {
	[text: string]:
		| string
		| number
		| boolean
		| Record<string, string | number | boolean | undefined>
		| undefined;
}

export interface IVideoSource {
	id?: number | string;
	title?: string;
	uri: string;
	type?: string;
	startPosition?: number;
	headers?: Headers;
	metadata?: {
		title?: string;
		subtitle?: string;
		description?: string;
		artist?: string;
		imageUri?: string;
	};
}

export interface IPlayerMenuData {
	type: Enums.PLAYER_MENU_DATA_TYPE;
	id?: number;
	index: number;
	code?: string;
	label: string;
	// Para subtítulos offline (sideloaded) - URI del archivo local
	uri?: string;
}

export interface ILanguagesMapping {
	[code: string]: string;
}

// Generic cast plumbing types now live in @overon/react-native-cast (PLAYER-240).
// The interfaces below are RNV-local orchestration/UI types kept in RNV.
export interface ICastMetadata {
	id?: number | string;
	title?: string;
	subtitle?: string;
	description?: string;
	liveStartDate?: number;
	adTagUrl?: string;
	adLanguage?: string;
	poster?: string;
	squaredPoster?: string;

	isOffline?: boolean;
	isLive?: boolean;
	hasNext?: boolean;

	startPosition?: number;
	mediaType?: "video" | "audio"; // Tipo de contenido multimedia
}

export interface ITimeMarkers {
	type: Enums.TIME_MARK_TYPE;
	start: number;
	end?: number;
	secondsToEnd?: number;
}

type YouboraCustomDimensions = {
	1?: string;
	2?: string;
	3?: string;
	4?: string;
	5?: string;
	6?: string;
	7?: string;
	8?: string;
	9?: string;
	10?: string;
};

/**
 * Metadata adicional del contenido para Youbora.
 * Según documentación NPAW: "Object containing mixed extra information
 * about the content like director, parental rating, device info or
 * the audio channels. This object may store any serializable key:value info."
 *
 */
export type YouboraContentMetadata = {
	[key: string]: string | number | boolean | undefined;
};

type YouboraContent = {
	transactionCode?: string;
	id?: string;
	type?: string;
	title?: string;
	program?: string;
	isLive?: boolean;
	playbackType?: string;
	tvShow?: string;
	season?: string;
	episodeTitle?: string;
	channel?: string;
	customDimension?: YouboraCustomDimensions;
	/** Saga o colección de películas relacionadas (contentSaga) */
	saga?: string;
	/** Subtítulos seleccionados (contentSubtitles) */
	subtitles?: string;
	/** Tecnología DRM usada (contentDrm) */
	drm?: string;
	/** Idioma del contenido (contentLanguage) */
	language?: string;
	/** Protocolo de streaming: HLS, DASH, etc. (contentStreamingProtocol) */
	streamingProtocol?: string;
	/** Metadata adicional del contenido (contentMetadata) */
	metadata?: YouboraContentMetadata;
};

export type IYoubora = {
	accountCode: string;
	username?: string;
	content?: YouboraContent;
	offline?: boolean;
	userObfuscateIp?: boolean;
};

export type IYouboraSettingsFormat = Enums.YOUBORA_FORMAT;

export interface GetYouboraOptionsProps {
	data: IYoubora;
	format?: IYouboraSettingsFormat;
}

export interface LiveSeekableCastRange {
	isMovingWindow: boolean;
	isLiveDone: boolean;
	startTime: number;
	endTime: number;
}

/*
 *  Audio Player Events
 *  Para invocarlo desde distintos puntos de la app
 *
 */

export interface AudioPlayerEventProps {
	id: number;
	slug: string;
	collection?: string;
	type?: string;
	mediaType?: Enums.MEDIA_TYPE;
	media_format?: string;
	stream?: {
		id: number;
		mpd?: string;
		m3u8?: string;
		slug: string;
		title?: string;
		station?: number;
		mediaType: Enums.MEDIA_TYPE;
	};
	// Pensado para los falsos media (streams de directo cortados para simular un media)
	epgEntry?: any;
	// Campo extraData para incluir cosas que podamos necesitar según proyecto
	extraData?: any;
	isAutoNext?: boolean;
}

export interface AudioPlayerActionEventProps {
	action: Enums.CONTROL_ACTION;
	value?: boolean | number;
}

export interface AudioPlayerProgressEventProps {}

/*
 *  Props Componentes
 *
 */

export interface SeekableRange {
	start: number;
	end: number;
}

export interface IBasicProgram {
	id: string;
	title?: string;
	startDate: number;
	endDate: number;
	extraData?: any;
}

/**
 * Interfaz unificada de SliderValues que puede ser utilizada por todos los flavours
 * independientemente de si trabajan con contenido VOD o DVR.
 *
 * Propiedades básicas (siempre presentes):
 * - minimumValue, maximumValue, progress, percentProgress, canSeekToEnd
 *
 * Propiedades específicas de VOD (opcionales):
 * - duration: Duración total del contenido VOD
 *
 * Propiedades específicas de DVR (opcionales):
 * - liveEdge: Posición temporal del live edge
 * - percentLiveEdge: Porcentaje del live edge en el slider (0.0 - 1.0)
 * - progressDatum: Timestamp absoluto de la posición actual
 * - liveEdgeOffset: Segundos de retraso respecto al live edge
 * - isProgramLive: Indica si el programa actual está en directo
 */
export interface SliderValues {
	// Propiedades básicas (obligatorias)
	minimumValue: number;
	maximumValue: number;
	progress: number;
	percentProgress: number; // Porcentaje del slider (0.0 - 1.0)
	canSeekToEnd: boolean; // Indica si se puede hacer seek hasta el final

	// Propiedades específicas de VOD (opcionales)
	duration?: number; // Duración del media para contenido VOD
	buffered?: number; // Segundos de contenido bufferizado (playableDuration de RNV).
	// Misma escala que `progress`/`maximumValue` en VOD, para pintar la barra de
	// buffer en el slot sliderVOD. Opcional: undefined si el dato no está disponible.

	midrollMarks?: number[]; // Cortes publicitarios pendientes (s), para marcarlos en la barra. Solo con `playerAds.midrolls` (EITB-2119)

	// Propiedades específicas de DVR (opcionales)
	liveEdge?: number | null; // Posición temporal del live edge
	percentLiveEdge?: number; // Porcentaje del live edge (0.0 - 1.0)
	progressDatum?: number | null; // Timestamp absoluto del progress
	liveEdgeOffset?: number | null; // Segundos por detrás del live edge
	isProgramLive?: boolean; // Indica si el programa está en directo
	isLiveEdgePosition?: boolean; // Indica si la posición actual está en el live edge
	playbackType?: Enums.DVR_PLAYBACK_TYPE; // Modo de reproducción DVR activo
}

export interface ProgressUpdateData extends SliderValues {
	isProgramLive?: boolean; // Indica si el programa está en directo
	isLiveEdgePosition?: boolean; // Si estamos en el edgeLive
	isPaused: boolean;
	isBuffering: boolean;
	playbackType?: Enums.DVR_PLAYBACK_TYPE;
	currentProgram?: IBasicProgram | null;
	windowCurrentSizeInSeconds?: number;
	canSeekToEnd: boolean; // Para VOD
}

export interface ButtonProps {
	id: Enums.CONTROL_ACTION;
	iconName?: string;
	value?: boolean | number;
	size?: Enums.BUTTON_SIZE;
	disabled?: boolean;
	accessibilityLabel?: string;
	children?: React.ReactNode;
	onPress?: (id: Enums.CONTROL_ACTION, value?: any) => void;
}

export interface TimeMarkButtonProps {
	title?: string;
	id?: Enums.CONTROL_ACTION;
	value?: boolean | number;
	disabled?: boolean;
	accessibilityLabel?: string;
	onPress?: (id: Enums.CONTROL_ACTION, value?: any) => void;
}

export interface TimeMarkExternalButtonProps {
	onPress?: () => void;
}

export interface NextButtonProps {
	onPress?: (id: Enums.CONTROL_ACTION, value?: any) => void;
}

export interface AirplayCastButtonProps {
	iconName?: string;
	disabled?: boolean;
	accessibilityLabel?: string;
	onPress?: (id: Enums.CONTROL_ACTION, value?: any) => void;
}

export interface LiveButtonProps {
	currentTime?: number;
	duration?: number;
	dvrTimeValue?: number;
	isDVR?: boolean;
	disabled?: boolean;
	isLiveEdgePosition?: boolean;
	accessibilityLabel?: string;
	onPress?: (id: Enums.CONTROL_ACTION, value?: any) => void;
}

export interface SkipButtonProps {
	id: Enums.CONTROL_ACTION.SKIP_INTRO | Enums.CONTROL_ACTION.SKIP_CREDITS;
	disabled?: boolean;
	accessibilityLabel?: string;
	currentTime?: number;
	onPress?: (id: Enums.CONTROL_ACTION, value?: any) => void;
}

export interface BackgroundPosterProps {
	poster?: string;
	children?: React.ReactNode;
}

export interface MenuItemProps {
	data: IPlayerMenuData;
	selected?: boolean;
	onPress?: (id: Enums.CONTROL_ACTION, value?: any) => void;
}

export interface HeaderMetadataProps {
	onPress?: (id: Enums.CONTROL_ACTION, value?: any) => void;
}

export interface MenuProps {
	menuData?: Array<IPlayerMenuData>;
	videoIndex?: number;
	audioIndex?: number;
	subtitleIndex?: number;
	speedRate?: number;
	onPress?: (id: CONTROL_ACTION, value?: any) => void;
	onClose?: () => void;
}

/** The local ad on screen, for `components.adOverlay`. Any of them can be missing (EITB-2119). */
export interface AdOverlayProps {
	position?: number; // 1-based, in its ad break
	total?: number; // ads in the break
	remainingSeconds?: number;
}

export interface SliderVODProps extends SliderValues {
	thumbnailsMetadata?: IThumbnailMetadata;
	onSlidingStart?: (value: number) => void;
	onSlidingMove?: (value: number) => void;
	onSlidingComplete?: (value: number) => void;
	avoidTexts?: boolean;
}

export interface SliderDVRProps extends SliderValues {
	thumbnailsMetadata?: IThumbnailMetadata;
	onSlidingStart?: (value: number) => void;
	onSlidingMove?: (value: number) => void;
	onSlidingComplete?: (value: number) => void;
	avoidTexts?: boolean;
}

export interface TimelineTextProps {
	value?: number | string;
	align?: "center" | "left" | "right";
	containerStyle?: any;
	textStyle?: any;
	category?: "h1" | "h2" | "h3" | "h4" | "h5" | "h6" | "s1" | "s2" | "p1" | "p2" | "c1" | "c2";
}

export interface ThumbnailCellProps {
	seconds: number;
	index?: number;
	active?: boolean;
	metadata: IThumbnailMetadata;
	cell_width?: number;
	offset?: number;
}

export interface ThumbnailsContainerProps {
	seconds?: number;
	metadata: IThumbnailMetadata;
	style?: any;
}

export interface TimelineProps {
	playerProgress?: IPlayerProgress;

	avoidThumbnails?: boolean;
	thumbnailsMetadata?: IThumbnailMetadata;

	// Components
	sliderVOD?: FunctionComponent<SliderVODProps>;
	sliderDVR?: FunctionComponent<SliderDVRProps>;

	// Events
	onSlidingStart?: (value: number) => void;
	onSlidingMove?: (value: number) => void;
	onSlidingComplete?: (value: number) => void;
}

export interface TimeMarksProps {
	playerProgress?: IPlayerProgress;
	playerTimeMarkers?: IPlayerTimeMarkers;
	style?: any;

	// La app gestiona el paso al siguiente vídeo (`events.onNext`). En `false`, saltar los créditos
	// lleva a su final (PLAYER-604); por defecto manda `NEXT`, como siempre.
	canGoNext?: boolean;

	// Custom Components
	components?: IPlayerCustomVideoComponents;

	// Events
	onPress?: (id: CONTROL_ACTION, value?: any) => void;
}

export interface IAudioPlayerContent {
	current?: AudioPlayerEventProps | null;
	next?: AudioPlayerEventProps | null;
}

export interface ControlsBarProps extends ICommonPlayerProps {
	preloading?: boolean;
	isContentLoaded?: boolean;
	isChangingSource?: boolean;
	pipEnabled?: boolean;

	// Custom Components
	components?: IPlayerCustomVideoComponents;

	// Events
	events: IInnerPlayerEvents;
}

export interface ControlsProps extends ICommonPlayerProps {
	preloading?: boolean;
	thumbnailsMetadata?: IThumbnailMetadata;
	avoidTimelineThumbnails?: boolean;
	isContentLoaded?: boolean;
	isChangingSource?: boolean;
	pipEnabled?: boolean;

	// Custom Components
	components?: IPlayerCustomVideoComponents;

	//Events
	events: IInnerPlayerEvents;
}

export interface AudioControlsProps extends ICommonPlayerProps {
	preloading?: boolean;
	isContentLoaded?: boolean;
	speedRate?: number;
	extraData?: any;

	// Custom Components
	components?: IPlayerCustomAudioComponents;

	//Events
	events: IInnerPlayerEvents;
}

export interface OverlayProps extends ICommonPlayerProps {
	preloading?: boolean;
	thumbnailsMetadata?: IThumbnailMetadata;
	avoidTimelineThumbnails?: boolean;

	alwaysVisible?: boolean;
	isChangingSource?: boolean;

	isContentLoaded?: boolean;
	pipEnabled?: boolean;

	menuData?: Array<IPlayerMenuData>;
	videoIndex?: number;
	audioIndex?: number;
	subtitleIndex?: number;
	speedRate?: number;

	// Milisegundos antes de auto-ocultar los controles (default 5000). Configurable
	// vía features.hideControlsDelay del Player.
	hideControlsDelay?: number;

	// Custom Components
	components?: IPlayerCustomVideoComponents;

	// Events
	events: IInnerPlayerEvents;
}

export interface AudioFlavourProps extends ICommonPlayerProps, ICommonFlavourProps {
	isAutoNext?: boolean;
	liveStartDate?: string;
	manifests?: Array<IManifest>;
	headers?: Headers;
	showExternalTudum?: boolean;
	playOffline?: boolean;
	languagesMapping?: ILanguagesMapping;

	// Extra data
	extraData?: any;

	// Custom data for Cast receiver
	customDataForCast?: Record<string, unknown>;

	// Style
	backgroundColor?: string;
	topDividerColor?: string;

	// Components
	controls?: FunctionComponent<AudioControlsProps>;
	components?: IPlayerCustomAudioComponents;
}

export interface AudioCastFlavourProps extends ICommonPlayerProps, ICommonFlavourProps {
	isAutoNext?: boolean;
	liveStartDate?: string;
	manifests?: Array<IManifest>;
	headers?: Headers;
	showExternalTudum?: boolean;
	playOffline?: boolean;

	languagesMapping?: ILanguagesMapping;

	// Extra data
	extraData?: any;

	// Custom data for Cast receiver
	customDataForCast?: Record<string, unknown>;

	// Style
	backgroundColor?: string;
	topDividerColor?: string;

	// Components
	controls?: FunctionComponent<AudioControlsProps>;
	components?: IPlayerCustomAudioComponents;
}

export interface NormalFlavourProps extends ICommonPlayerProps, ICommonFlavourProps {
	isAutoNext?: boolean;
	liveStartDate?: string;
	manifests?: Array<IManifest>;
	headers?: Headers;
	showExternalTudum?: boolean;
	playOffline?: boolean;

	audioIndex?: number;
	subtitleIndex?: number;
	languagesMapping?: ILanguagesMapping;
	subtitleStyle?: SubtitleStyle;

	avoidTimelineThumbnails?: boolean;

	// Custom Components
	components?: IPlayerCustomVideoComponents;
}

export interface CastFlavourProps extends ICommonPlayerProps, ICommonFlavourProps {
	isAutoNext?: boolean;
	liveStartDate?: string;
	manifests?: Array<IManifest>;
	headers?: Headers;
	showExternalTudum?: boolean;
	playOffline?: boolean;

	audioIndex?: number;
	subtitleIndex?: number;
	languagesMapping?: ILanguagesMapping;

	avoidTimelineThumbnails?: boolean;

	// Custom data for Cast receiver
	customDataForCast?: Record<string, unknown>;
	/** PLAYER-600: directo con DVR que sonaba en la tele al perder la conexión. */
	castRejoinUri?: { current: string | null };

	// Custom Components
	components?: IPlayerCustomVideoComponents;
}

export interface PlayerProps extends ICommonPlayerProps, ICommonFlavourProps {
	manifests?: Array<IManifest>;
	showExternalTudum?: boolean;
	headers?: Headers;
	playOffline?: boolean;
	liveStartDate?: string;
	isAutoNext?: boolean;

	languagesMapping?: ILanguagesMapping;
	audioIndex?: number;
	subtitleIndex?: number;
	subtitleStyle?: SubtitleStyle;

	avoidTimelineThumbnails?: boolean;
	avoidRotation?: boolean;
	avoidDownloadsManagement?: boolean;
	// Android: al desmontar, vuelve al modo inmersivo de la app en vez de dejar visibles las barras
	// del sistema. Para apps que viven en `stickyImmersive` (ver `restoreSystemBarsOnExit`).
	immersiveOnExit?: boolean;

	// Custom data for Cast receiver
	customDataForCast?: Record<string, unknown>;

	// Custom Components
	components?: IPlayerCustomVideoComponents;
}

export interface AudioPlayerContentsDpo extends ICommonPlayerProps, ICommonFlavourProps {
	collection: Enums.COLLECTION;
	showExternalTudum?: boolean;
	playOffline?: boolean;
	manifests?: Array<IManifest>;
	headers?: Headers;
	extraData?: any;
	isAutoNext?: boolean;

	// Custom Components
	components?: IPlayerCustomAudioComponents;
}

export interface AudioPlayerProps {
	playerMaxHeight?: number;
	backgroundColor?: string;
	topDividerColor?: string;
	style?: any;

	// Components
	controls?: FunctionComponent<AudioControlsProps>;
	loader?: FunctionComponent;

	// Utils
	fetchContentData?: (data: AudioPlayerEventProps) => Promise<AudioPlayerContentsDpo | null>;
}
