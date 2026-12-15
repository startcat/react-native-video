import { CAST_AFTER_LIVE_EDGE_SECONDS, resolveCastStart } from "../castStart";

describe("resolveCastStart (PLAYER-602)", () => {
	it("un VOD empieza en la posición de su fuente, que viene en milisegundos", () => {
		expect(resolveCastStart({ isLive: false, sourceStartMs: 50_970 }).startPosition).toBe(
			50.97
		);
		expect(resolveCastStart({ isLive: false }).startPosition).toBe(0);
	});

	it("un VOD no hace caso de la opción de los directos", () => {
		expect(
			resolveCastStart({ isLive: false, sourceStartMs: 4_000, skipLiveEntryAd: true })
		).toEqual({ startPosition: 4, isDVR: undefined });
	});

	it.each([true, false, undefined])(
		"un directo sin la opción sale como siempre (isDVR %p)",
		isDVR => {
			expect(resolveCastStart({ isLive: true, isDVR, sourceStartMs: 30_000 })).toEqual({
				startPosition: 0,
				isDVR,
			});
		}
	);

	it.each([true, false])(
		"con la opción empieza después del final de la ventana (isDVR %p)",
		isDVR => {
			expect(resolveCastStart({ isLive: true, isDVR, skipLiveEntryAd: true })).toEqual({
				startPosition: CAST_AFTER_LIVE_EDGE_SECONDS,
				isDVR: true,
			});
		}
	);

	it("queda después del directo aunque la tele cuente en hora absoluta", () => {
		expect(CAST_AFTER_LIVE_EDGE_SECONDS).toBeGreaterThan((Date.now() / 1000) * 2);
	});
});
