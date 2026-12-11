/*
 * PLAYER-585: errores de anuncio, clic, posición del postroll y tamaño del corte.
 */

import { AdEventsHandler } from "../AdEventsHandler";

import type { OnReceiveAdEventData } from "../../../../../types/events";

jest.mock(
	"@overon/react-native-overon-player-analytics-plugins",
	() => ({ PlayerAnalyticsEvents: jest.fn() }),
	{ virtual: true }
);

const buildEvent = (event: string, data?: Record<string, unknown>): OnReceiveAdEventData =>
	({ event, data }) as unknown as OnReceiveAdEventData;

describe("AdEventsHandler (PLAYER-585)", () => {
	let on: jest.Mock;
	let handler: AdEventsHandler;

	const nombres = () => on.mock.calls.map(c => c[0]);
	const payloads = (event: string) =>
		on.mock.calls.filter(c => c[0] === event).map(c => c[1] as Record<string, unknown>);
	const emit = (event: string, data?: Record<string, unknown>) =>
		handler.handleAdEvent(buildEvent(event, data));

	beforeEach(() => {
		jest.spyOn(console, "log").mockImplementation(() => undefined);
		jest.spyOn(console, "warn").mockImplementation(() => undefined);
		on = jest.fn();
		handler = new AdEventsHandler({ on } as unknown as ConstructorParameters<
			typeof AdEventsHandler
		>[0]);
	});

	afterEach(() => {
		jest.restoreAllMocks();
	});

	describe("ERROR", () => {
		const errorAndroid = {
			message: "The VAST response document is empty.",
			code: "VAST_MEDIA_LOAD_TIMEOUT",
			codeNumber: "402",
			type: "PLAY",
		};

		it("con anuncio en curso: onAdError, onAdEnd sin completar y cierre del corte, en ese orden", () => {
			emit("CONTENT_PAUSE_REQUESTED", { podIndex: "0", timeOffset: "0", totalAds: "1" });
			emit("STARTED", { adId: "ad-1", podIndex: "0", duration: "10" });
			on.mockClear();

			emit("ERROR", errorAndroid);

			expect(nombres()).toEqual(["onAdError", "onAdEnd", "onAdBreakEnd"]);
			expect(payloads("onAdError")[0]).toEqual(
				expect.objectContaining({
					adId: "ad-1",
					adBreakId: expect.stringMatching(/^adbreak_/),
					errorCode: "402",
					errorMessage: errorAndroid.message,
					errorType: "play",
					fatal: true,
				})
			);
			expect(payloads("onAdEnd")[0]).toEqual({ adId: "ad-1", completed: false });
			expect(handler.getIsAdPlaying()).toBe(false);
			expect(handler.getCurrentAdBreakId()).toBeUndefined();
		});

		it("antes de STARTED, con el corte abierto: onAdError y cierre, sin onAdEnd", () => {
			emit("CONTENT_PAUSE_REQUESTED", { podIndex: "0", timeOffset: "0", totalAds: "1" });
			on.mockClear();

			emit("ERROR", errorAndroid);

			expect(nombres()).toEqual(["onAdError", "onAdBreakEnd"]);
			expect(payloads("onAdError")[0]?.adId).toBeUndefined();
		});

		it("sin corte abierto (fallo de carga): solo onAdError", () => {
			emit("ERROR", { message: "Ads request failed", code: 1005, type: 1 });

			expect(nombres()).toEqual(["onAdError"]);
			expect(payloads("onAdError")[0]).toEqual(
				expect.objectContaining({ errorCode: "1005", errorType: "load", fatal: true })
			);
		});

		it("el mismo código en Android (codeNumber) y en iOS (número)", () => {
			emit("ERROR", errorAndroid);
			emit("ERROR", { message: "timeout", code: 402, type: 2 });

			expect(payloads("onAdError").map(p => [p.errorCode, p.errorType])).toEqual([
				["402", "play"],
				["402", "play"],
			]);
		});

		it("sin codeNumber, el nombre del código de Android", () => {
			emit("ERROR", { message: "m", code: "VAST_EMPTY_RESPONSE", type: "LOAD" });

			expect(payloads("onAdError")[0]).toEqual(
				expect.objectContaining({ errorCode: "VAST_EMPTY_RESPONSE", errorType: "load" })
			);
		});

		it("un CONTENT_RESUME_REQUESTED posterior no vuelve a cerrar el corte", () => {
			emit("CONTENT_PAUSE_REQUESTED", { podIndex: "0", timeOffset: "0", totalAds: "1" });
			emit("ERROR", errorAndroid);
			on.mockClear();

			emit("CONTENT_RESUME_REQUESTED");

			expect(nombres()).toEqual(["onContentResume"]);
		});
	});

	describe("errores no fatales (VMAP)", () => {
		it("LOG con error de Android: onAdError no fatal, sin cerrar nada", () => {
			emit("CONTENT_PAUSE_REQUESTED", { podIndex: "1", timeOffset: "15", totalAds: "2" });
			emit("STARTED", { adId: "ad-1", podIndex: "1" });
			on.mockClear();

			emit("LOG", {
				type: "adPlayError",
				errorCode: "405",
				errorMessage: "Problem displaying MediaFile",
			});

			expect(nombres()).toEqual(["onAdError"]);
			expect(payloads("onAdError")[0]).toEqual(
				expect.objectContaining({ errorCode: "405", errorType: "play", fatal: false })
			);
			expect(handler.getIsAdPlaying()).toBe(true);
			expect(handler.getCurrentAdBreakId()).toBeDefined();
		});

		it("LOG con error de iOS (dentro de logData)", () => {
			emit("LOG", {
				logData: { type: "adLoadError", errorCode: 1005, errorMessage: "Fetch failed" },
			});

			expect(payloads("onAdError")[0]).toEqual(
				expect.objectContaining({ errorCode: "1005", errorType: "load", fatal: false })
			);
		});

		it("LOG sin error no emite nada", () => {
			emit("LOG", { type: "info", message: "algo" });

			expect(nombres()).toEqual([]);
		});

		it("AD_BREAK_FETCH_ERROR solo: onAdError no fatal de carga, al cerrar la ventana", () => {
			jest.useFakeTimers();
			emit("AD_BREAK_FETCH_ERROR", { adBreakTime: "30" });
			expect(payloads("onAdError")).toHaveLength(0);

			jest.advanceTimersByTime(1000);

			expect(payloads("onAdError")).toEqual([
				expect.objectContaining({
					errorCode: "AD_BREAK_FETCH_ERROR",
					errorType: "load",
					fatal: false,
				}),
			]);
			jest.useRealTimers();
		});

		it("LOG 1009 y después AD_BREAK_FETCH_ERROR: solo el 1009 (sin relleno)", () => {
			jest.useFakeTimers();
			emit("LOG", { type: "adLoadError", errorCode: "1009", errorMessage: "VAST vacío" });
			emit("AD_BREAK_FETCH_ERROR", { adBreakTime: "30" });
			jest.advanceTimersByTime(2000);

			expect(payloads("onAdError").map(p => p.errorCode)).toEqual(["1009"]);
			jest.useRealTimers();
		});

		it("AD_BREAK_FETCH_ERROR y después LOG 1009: el LOG sustituye al fetch pendiente", () => {
			jest.useFakeTimers();
			emit("AD_BREAK_FETCH_ERROR", { adBreakTime: "30" });
			emit("LOG", { type: "adLoadError", errorCode: "1009", errorMessage: "VAST vacío" });
			jest.advanceTimersByTime(2000);

			expect(payloads("onAdError").map(p => p.errorCode)).toEqual(["1009"]);
			jest.useRealTimers();
		});

		it("dos fallos de corte separados dan dos onAdError", () => {
			jest.useFakeTimers();
			emit("AD_BREAK_FETCH_ERROR", { adBreakTime: "30" });
			jest.advanceTimersByTime(1500);
			emit("LOG", { type: "adLoadError", errorCode: "1005", errorMessage: "m" });

			expect(payloads("onAdError").map(p => p.errorCode)).toEqual([
				"AD_BREAK_FETCH_ERROR",
				"1005",
			]);
			jest.useRealTimers();
		});
	});

	describe("clic", () => {
		it.each(["CLICKED", "CLICK"])("%s da onAdClick con el anuncio en curso", evento => {
			emit("STARTED", { adId: "ad-7", podIndex: "0" });
			on.mockClear();

			emit(evento);

			expect(nombres()).toEqual(["onAdClick"]);
			expect(payloads("onAdClick")[0]).toEqual({ adId: "ad-7" });
		});

		it("TAPPED (toque en el vídeo) no es un clic ni un evento desconocido", () => {
			emit("TAPPED");

			expect(nombres()).toEqual([]);
			expect(console.warn).not.toHaveBeenCalled();
		});
	});

	describe("posición del corte", () => {
		it("postroll: timeOffset -1 da adBreakPosition -1", () => {
			emit("CONTENT_PAUSE_REQUESTED", { podIndex: "-1", timeOffset: "-1", totalAds: "1" });

			expect(payloads("onAdBreakBegin")[0]).toEqual(
				expect.objectContaining({ adBreakPosition: -1, adCount: 1 })
			);
		});

		it("postroll solo con podIndex -1 también da -1", () => {
			emit("STARTED", { adId: "a", podIndex: "-1" });

			expect(payloads("onAdBreakBegin")[0]?.adBreakPosition).toBe(-1);
		});

		it("preroll y midroll no cambian: 0 y ms", () => {
			emit("CONTENT_PAUSE_REQUESTED", { podIndex: "0", timeOffset: "0", totalAds: "1" });
			emit("CONTENT_RESUME_REQUESTED");
			emit("CONTENT_PAUSE_REQUESTED", { podIndex: "1", timeOffset: "15.5", totalAds: "2" });

			expect(payloads("onAdBreakBegin").map(p => p.adBreakPosition)).toEqual([0, 15500]);
		});
	});

	describe("tamaño y posición del corte desde LOADED (iOS)", () => {
		it("CONTENT_PAUSE_REQUESTED sin datos usa el pod del último LOADED", () => {
			emit("LOADED", { adId: "a", podIndex: -1, timeOffset: -1, totalAds: 2 });
			emit("CONTENT_PAUSE_REQUESTED");

			expect(payloads("onAdBreakBegin")[0]).toEqual(
				expect.objectContaining({ adCount: 2, adBreakPosition: -1 })
			);
		});

		it("el LOADED se usa una sola vez", () => {
			emit("LOADED", { podIndex: 0, timeOffset: 0, totalAds: 1 });
			emit("CONTENT_PAUSE_REQUESTED");
			emit("CONTENT_RESUME_REQUESTED");
			emit("CONTENT_PAUSE_REQUESTED");

			const pods = payloads("onAdBreakBegin");
			expect(pods[0]).toEqual(expect.objectContaining({ adCount: 1, adBreakPosition: 0 }));
			expect(pods[1]?.adCount).toBeUndefined();
			expect(pods[1]?.adBreakPosition).toBeUndefined();
		});

		it("un LOADED con el corte abierto (precarga del pod) no se guarda", () => {
			emit("LOADED", { podIndex: 1, timeOffset: 15, totalAds: 2 });
			emit("CONTENT_PAUSE_REQUESTED");
			emit("STARTED", { adId: "a1", podIndex: 1 });
			emit("LOADED", { podIndex: 1, timeOffset: 15, totalAds: 2, adPosition: 2 });
			emit("CONTENT_RESUME_REQUESTED");
			emit("CONTENT_PAUSE_REQUESTED");

			expect(payloads("onAdBreakBegin")[1]?.adCount).toBeUndefined();
		});

		it("si CONTENT_PAUSE_REQUESTED trae el pod (Android), manda el suyo", () => {
			emit("LOADED", { podIndex: 0, timeOffset: 0, totalAds: 1 });
			emit("CONTENT_PAUSE_REQUESTED", { podIndex: "2", timeOffset: "30", totalAds: "3" });

			expect(payloads("onAdBreakBegin")[0]).toEqual(
				expect.objectContaining({ adCount: 3, adBreakPosition: 30000 })
			);
		});

		it("LOADED tardío (después de la pausa): completa el corte abierto sin pod", () => {
			emit("CONTENT_PAUSE_REQUESTED");
			emit("LOADED", { podIndex: -1, timeOffset: -1, totalAds: 2 });

			expect(handler.getCurrentAdBreakBegin()).toEqual(
				expect.objectContaining({ adCount: 2, adBreakPosition: -1 })
			);
			// No se reemite el inicio del corte, y el pod no pasa al corte siguiente.
			expect(payloads("onAdBreakBegin")).toHaveLength(1);
			emit("CONTENT_RESUME_REQUESTED");
			emit("CONTENT_PAUSE_REQUESTED");
			expect(payloads("onAdBreakBegin")[1]?.adCount).toBeUndefined();
		});

		it("LOADED con el corte abierto que ya tiene pod: no lo cambia", () => {
			emit("CONTENT_PAUSE_REQUESTED", { podIndex: "1", timeOffset: "15", totalAds: "2" });
			emit("LOADED", { podIndex: 2, timeOffset: 30, totalAds: 3 });

			expect(handler.getCurrentAdBreakBegin()).toEqual(
				expect.objectContaining({ adCount: 2, adBreakPosition: 15000 })
			);
		});

		it("el ERROR descarta el pod guardado del LOADED", () => {
			emit("LOADED", { podIndex: 0, timeOffset: 0, totalAds: 1 });
			emit("ERROR", { message: "m", code: 1005, type: 1 });
			emit("CONTENT_PAUSE_REQUESTED");

			expect(payloads("onAdBreakBegin")[0]?.adCount).toBeUndefined();
		});
	});

	describe("DAI: AD_BREAK_ENDED", () => {
		it("sin corte abierto no manda onAdBreakEnd", () => {
			emit("AD_BREAK_STARTED", { adBreakId: "b1" });
			emit("ERROR", { message: "m", codeNumber: "402", type: "PLAY" });
			on.mockClear();

			emit("AD_BREAK_ENDED");

			expect(nombres()).toEqual([]);
		});
	});
});
