import type { StyleProp, ViewProps, ViewStyle } from "react-native";
import type { Headers } from "../player/types";
import type { ReactVideoEvents } from "./events";
import type FilterType from "./FilterType";
import type { ISO639_1 } from "./language";
import type VideoResizeMode from "./ResizeMode";

export type EnumValues<T extends string | number> = T extends string ? `${T}` | T : T;

// DANI - Añadimos el ID y el TITLE
export type ReactVideoSourceProperties = {
	uri?: string;
	id?: string;
	title?: string;
	isNetwork?: boolean;
	isAsset?: boolean;
	shouldCache?: boolean;
	type?: string;
	mainVer?: number;
	patchVer?: number;
	headers?: Headers;
	startPosition?: number;
	cropStart?: number;
	cropEnd?: number;
	metadata?: VideoMetadata;
};

export type ReactVideoSource = Readonly<
	Omit<ReactVideoSourceProperties, "uri"> & {
		uri?: string | NodeRequire;
	}
>;

export type VideoMetadata = Readonly<{
	title?: string;
	subtitle?: string;
	description?: string;
	artist?: string;
	imageUri?: string;
}>;

export type DebugConfig = Readonly<{
	enable?: boolean;
	thread?: boolean;
}>;

export enum DRMType {
	WIDEVINE = "widevine",
	PLAYREADY = "playready",
	CLEARKEY = "clearkey",
	FAIRPLAY = "fairplay",
}

export type Drm = Readonly<{
	type?: DRMType;
	licenseServer?: string;
	headers?: Headers;
	contentId?: string; // ios
	certificateUrl?: string; // ios
	base64Certificate?: boolean; // ios default: false
}>;

export enum BufferingStrategyType {
	DEFAULT = "Default",
	DISABLE_BUFFERING = "DisableBuffering",
	DEPENDING_ON_MEMORY = "DependingOnMemory",
}

export type BufferConfigLive = {
	maxPlaybackSpeed?: number;
	minPlaybackSpeed?: number;
	maxOffsetMs?: number;
	minOffsetMs?: number;
	targetOffsetMs?: number;
};

export type BufferConfig = {
	minBufferMs?: number;
	maxBufferMs?: number;
	bufferForPlaybackMs?: number;
	bufferForPlaybackAfterRebufferMs?: number;
	backBufferDurationMs?: number; // Android
	maxHeapAllocationPercent?: number;
	minBackBufferMemoryReservePercent?: number;
	minBufferMemoryReservePercent?: number;
	cacheSizeMB?: number;
	live?: BufferConfigLive;
};

export enum SelectedTrackType {
	SYSTEM = "system",
	DISABLED = "disabled",
	TITLE = "title",
	LANGUAGE = "language",
	INDEX = "index",
}

export type SelectedTrack = {
	type: SelectedTrackType;
	value?: string | number;
};

export enum SelectedVideoTrackType {
	AUTO = "auto",
	DISABLED = "disabled",
	RESOLUTION = "resolution",
	INDEX = "index",
}

export type SelectedVideoTrack = {
	type: SelectedVideoTrackType;
	value?: string | number;
};

export type SubtitleStyle = {
	fontSize?: number;
	paddingTop?: number;
	paddingBottom?: number;
	paddingLeft?: number;
	paddingRight?: number;
	opacity?: number;
	backgroundColor?: string; // Android only - hex color or named color
	verticalAlignment?: "top" | "middle" | "center" | "bottom"; // Android only
};

export enum TextTrackType {
	SUBRIP = "application/x-subrip",
	TTML = "application/ttml+xml",
	VTT = "text/vtt",
}

export type TextTracks = {
	title: string;
	language: ISO639_1;
	type: TextTrackType;
	uri: string;
}[];

export type TextTrackSelectionType = "system" | "disabled" | "title" | "language" | "index";

export type SelectedTextTrack = Readonly<{
	type: TextTrackSelectionType;
	value?: string | number;
}>;

export type AudioTrackSelectionType = "system" | "disabled" | "title" | "language" | "index";

export type SelectedAudioTrack = Readonly<{
	type: AudioTrackSelectionType;
	value?: string | number;
}>;

export type Chapters = {
	title: string;
	startTime: number;
	endTime: number;
	uri?: string;
};

export enum FullscreenOrientationType {
	ALL = "all",
	LANDSCAPE = "landscape",
	PORTRAIT = "portrait",
}

export enum IgnoreSilentSwitchType {
	INHERIT = "inherit",
	IGNORE = "ignore",
	OBEY = "obey",
}

export enum MixWithOthersType {
	INHERIT = "inherit",
	MIX = "mix",
	DUCK = "duck",
}

export enum PosterResizeModeType {
	CONTAIN = "contain",
	CENTER = "center",
	COVER = "cover",
	NONE = "none",
	REPEAT = "repeat",
	STRETCH = "stretch",
}

export type AudioOutput = "speaker" | "earpiece";

export type ControlsStyles = {
	hideSeekBar?: boolean;
	seekIncrementMS?: number;
};

export interface ReactVideoProps extends ReactVideoEvents, ViewProps {
	source?: ReactVideoSource;
	drm?: Drm;
	playOffline?: boolean;
	multiSession?: boolean; // android
	style?: StyleProp<ViewStyle>;
	adTagUrl?: string;
	adLanguage?: string; // BCP-47 language code for the IMA SDK UI (e.g. "es", "en"). When omitted, iOS falls back to the device locale and Android to the ImaSdkSettings default. Note: `eu` is NOT supported by IMA — use `es` on Basque devices.
	adVastLoadTimeoutMs?: number; // IMA VAST load timeout in ms (ad tag request and wrappers). 0 or omitted: IMA default.
	adMediaLoadTimeoutMs?: number; // IMA ad media file load timeout in ms. 0 or omitted: IMA default (8 s).
	skipAdsOnExternalPlayback?: boolean; // iOS: discard IMA ad breaks while AirPlay is active. Default false.
	controlAdBreaks?: boolean; // JS decides which VMAP breaks play: `resolveAdBreak` on iOS, `seek` on Android. Default false.
	skipMidrolls?: boolean; // Android, with `controlAdBreaks`: no mid-roll plays. On iOS, answer AD_BREAK_READY. Default false.
	hideAdLabel?: boolean; // IMA does not draw its "Ad 1 of 2 (0:08)" label; "Learn more" and "Skip" stay. Default false.
	audioOutput?: AudioOutput; // Mobile
	automaticallyWaitsToMinimizeStalling?: boolean; // iOS
	bufferConfig?: BufferConfig; // Android
	bufferingStrategy?: BufferingStrategyType;
	chapters?: Chapters[]; // iOS
	contentStartTime?: number; // Android
	controls?: boolean;
	currentPlaybackTime?: number; // Android
	disableFocus?: boolean;
	disableDisconnectError?: boolean; // Android
	filter?: EnumValues<FilterType>; // iOS
	filterEnabled?: boolean; // iOS
	focusable?: boolean; // Android
	fullscreen?: boolean; // iOS
	fullscreenAutorotate?: boolean; // iOS
	fullscreenOrientation?: EnumValues<FullscreenOrientationType>; // iOS
	hideShutterView?: boolean; //	Android
	ignoreSilentSwitch?: EnumValues<IgnoreSilentSwitchType>; // iOS
	minLoadRetryCount?: number; // Android
	maxBitRate?: number;
	mixWithOthers?: EnumValues<MixWithOthersType>; // iOS
	muted?: boolean;
	paused?: boolean;
	pictureInPicture?: boolean; // Android, iOS — true enters PiP now; on Android the exit is user-driven
	enterPictureInPictureOnLeave?: boolean; // Android, iOS — auto-enter PiP on app background while playing
	playInBackground?: boolean;
	playWhenInactive?: boolean; // iOS
	poster?: string;
	posterResizeMode?: EnumValues<PosterResizeModeType>;
	preferredForwardBufferDuration?: number; // iOS
	preventsDisplaySleepDuringVideoPlayback?: boolean;
	progressUpdateInterval?: number;
	rate?: number;
	repeat?: boolean;
	reportBandwidth?: boolean; //Android
	resizeMode?: EnumValues<VideoResizeMode>;
	showNotificationControls?: boolean; // Android, iOS
	selectedAudioTrack?: SelectedTrack;
	selectedTextTrack?: SelectedTrack;
	selectedVideoTrack?: SelectedVideoTrack; // android
	subtitleStyle?: SubtitleStyle; // android
	shutterColor?: string; // Android
	textTracks?: TextTracks;
	testID?: string;
	useTextureView?: boolean; // Android
	useSecureView?: boolean; // Android
	volume?: number;
	localSourceEncryptionKeyScheme?: string;
	debug?: DebugConfig;
	allowsExternalPlayback?: boolean; // iOS
	controlsStyles?: ControlsStyles; // Android
}
