import { loadDuringAdIsContent, opensAdBreak, showsExternalPoster } from "../adBreakPolicy";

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

describe("póster con el vídeo en la tele (PLAYER-606)", () => {
	const onTv = { isExternalPlaybackActive: true, isPlayingAd: false };

	it("tapa el vídeo mientras el contenido está en la tele", () => {
		expect(showsExternalPoster(onTv)).toBe(true);
		expect(showsExternalPoster({ ...onTv, skipAdsOnExternalPlayback: true })).toBe(true);
		expect(showsExternalPoster({ ...onTv, isExternalPlaybackActive: false })).toBe(false);
	});

	it("no tapa el anuncio que se queda en el dispositivo", () => {
		const ad = { ...onTv, isPlayingAd: true };
		expect(showsExternalPoster({ ...ad, skipAdsOnExternalPlayback: true })).toBe(false);
	});

	it("sin la opción, el anuncio va a la tele y el póster sigue", () => {
		expect(showsExternalPoster({ ...onTv, isPlayingAd: true })).toBe(true);
	});
});

describe("loadDuringAdIsContent: un onLoad que llega con el anuncio sin cerrar", () => {
	it("en Android es siempre del contenido: el nativo no avisa de la carga de un anuncio", () => {
		expect(loadDuringAdIsContent("android", "content")).toBe(true);
	});

	it("en iOS puede ser del anuncio", () => {
		expect(loadDuringAdIsContent("ios", "content")).toBe(false);
	});

	it("el del tudum no trae las pistas del contenido", () => {
		expect(loadDuringAdIsContent("android", "tudum")).toBe(false);
		expect(loadDuringAdIsContent("android", null)).toBe(false);
	});
});
