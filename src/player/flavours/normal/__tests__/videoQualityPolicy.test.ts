import { SelectedVideoTrackType } from "../../../../types/video";
import { resolveVideoQuality } from "../videoQualityPolicy";

describe("resolveVideoQuality (PLAYER-603)", () => {
	it("en HLS pone un tope de bitrate, y ninguno en automática", () => {
		expect(resolveVideoQuality(1000000, true)).toEqual({ index: 1000000, maxBitRate: 1000000 });
		expect(resolveVideoQuality(-1, true)).toEqual({ index: -1, maxBitRate: 0 });
	});

	it("sin HLS elige la pista de vídeo, o la automática", () => {
		expect(resolveVideoQuality(2, false)).toEqual({
			index: 2,
			selectedVideoTrack: { type: SelectedVideoTrackType.INDEX, value: 2 },
		});
		expect(resolveVideoQuality(-1, false)).toEqual({
			index: -1,
			selectedVideoTrack: { type: SelectedVideoTrackType.AUTO },
		});
	});
});
