/*
 *  Handler específico para eventos de metadatos
 *
 */

import {
	PlayerAnalyticsEvents,
	type AnalyticsEventMap,
} from "@overon/react-native-overon-player-analytics-plugins";

import type { OnTimedMetadataData } from "../../../../specs/VideoNativeComponent";

import type { OnLoadData } from "../../../../types/events";

export class MetadataEventsHandler {
	private analyticsEvents: PlayerAnalyticsEvents;
	// Los metadatos que onLoad mandó a los plugins. Un plugin que llega después
	// los recibe al ponerse al día (PLAYER-580).
	private lastLoadedMetadata?: AnalyticsEventMap["onMetadataLoaded"];

	constructor(analyticsEvents: PlayerAnalyticsEvents) {
		this.analyticsEvents = analyticsEvents;
	}

	handleLoad = (data: OnLoadData) => {
		// Construir metadatos del contenido
		const metadata = {
			duration: data.duration * 1000, // Convertir a milisegundos
			naturalSize: data.naturalSize,
			audioTracks: data.audioTracks,
			textTracks: data.textTracks,
			videoTracks: data.videoTracks,
		};

		this.lastLoadedMetadata = { metadata };
		this.analyticsEvents.on("onMetadataLoaded", this.lastLoadedMetadata);
	};

	getLastLoadedMetadata = () => this.lastLoadedMetadata;

	// Fuente nueva: los metadatos de la anterior ya no valen.
	clearLastLoadedMetadata = () => {
		this.lastLoadedMetadata = undefined;
	};

	handleTimedMetadata = (data: OnTimedMetadataData) => {
		// Manejar metadatos temporales (captions, chapters, etc.)
		console.log("[MetadataEventsHandler] Timed metadata:", data.metadata);

		this.analyticsEvents.on("onMetadataUpdate", {
			metadata: data.metadata,
		});
	};
}
