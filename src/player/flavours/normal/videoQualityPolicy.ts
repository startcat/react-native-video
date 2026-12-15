import { type SelectedVideoTrack, SelectedVideoTrackType } from "../../../types/video";

/**
 * Calidad de vídeo del flavour normal, elegida en el menú o dada de inicio
 * (`initialState.videoIndex`, PLAYER-603).
 *
 * El índice es el de la opción del menú: -1 es la automática. En HLS es un tope de
 * bitrate (`maxBitRate`, 0 sin tope) y en lo demás, el índice de la pista de vídeo.
 */
export interface VideoQuality {
	index: number;
	maxBitRate?: number;
	selectedVideoTrack?: SelectedVideoTrack;
}

export const resolveVideoQuality = (index: number, isHLS: boolean): VideoQuality => {
	if (isHLS) {
		return { index, maxBitRate: index === -1 ? 0 : index };
	}

	return {
		index,
		selectedVideoTrack:
			index === -1
				? { type: SelectedVideoTrackType.AUTO }
				: { type: SelectedVideoTrackType.INDEX, value: index },
	};
};
