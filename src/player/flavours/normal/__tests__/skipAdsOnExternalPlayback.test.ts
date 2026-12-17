import { readFileSync } from "fs";
import { resolve } from "path";

// La opción sale de `playerAds` y llega al nativo de iOS con otro nombre: si un eslabón falta,
// los anuncios de IMA vuelven a cortar AirPlay sin ningún error.
const ROOT = resolve(__dirname, "../../../../..");
const read = (file: string) => readFileSync(resolve(ROOT, file), "utf8");

describe("playerAds.skipOnExternalPlayback llega a iOS (PLAYER-606)", () => {
	it.each(["normal", "audio"])("el flavour %s la pasa a Video", flavour => {
		expect(read(`src/player/flavours/${flavour}/index.tsx`)).toContain(
			"skipAdsOnExternalPlayback={props?.playerAds?.skipOnExternalPlayback}"
		);
	});

	it("Video la declara en el componente nativo", () => {
		expect(read("src/specs/VideoNativeComponent.ts")).toContain(
			"skipAdsOnExternalPlayback?: boolean"
		);
		expect(read("ios/Video/RCTVideoManager.m")).toContain(
			"RCT_EXPORT_VIEW_PROPERTY(skipAdsOnExternalPlayback, BOOL)"
		);
		expect(read("ios/Video/RCTVideo.swift")).toContain("func setSkipAdsOnExternalPlayback(");
	});

	it("IMA la mira al ofrecer cada corte (EITB-2119), al cargarlo y al pedir la pausa", () => {
		const manager = read("ios/Video/Features/RCTIMAAdsManager.swift");
		expect(manager.match(/shouldSkipAdBreak\(\)/g)).toHaveLength(3);
	});
});
