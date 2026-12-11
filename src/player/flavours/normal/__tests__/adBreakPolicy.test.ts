import { opensAdBreak } from "../adBreakPolicy";

/**
 * Inicio de un corte de IMA en el flavour normal — PLAYER-592.
 *
 * En Android, entre `CONTENT_PAUSE_REQUESTED` y `STARTED` el reproductor ya está en el
 * anuncio y sus ticks llegan como progreso (`seekableDuration` = la del anuncio,
 * `currentTime` ≈ 0). La guarda `isPlayingAdRef` tiene que ponerse ya en la pausa.
 */
describe("adBreakPolicy — opensAdBreak", () => {
	it("el corte empieza con CONTENT_PAUSE_REQUESTED, antes de STARTED (PLAYER-592)", () => {
		expect(opensAdBreak("CONTENT_PAUSE_REQUESTED")).toBe(true);
	});

	it("AD_BREAK_STARTED y STARTED siguen abriendo el corte", () => {
		expect(opensAdBreak("AD_BREAK_STARTED")).toBe(true);
		expect(opensAdBreak("STARTED")).toBe(true);
	});

	it("ni el fin del corte ni los eventos de dentro del anuncio lo abren", () => {
		for (const event of [
			"CONTENT_RESUME_REQUESTED",
			"AD_BREAK_ENDED",
			"ALL_ADS_COMPLETED",
			"LOADED",
			"AD_PROGRESS",
			"COMPLETED",
			"SKIPPED",
			"ERROR",
		]) {
			expect(opensAdBreak(event)).toBe(false);
		}
	});
});
