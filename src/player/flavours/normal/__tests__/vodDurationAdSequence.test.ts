import { opensAdBreak } from "../adBreakPolicy";
import {
	resolveVodDuration,
	shouldReplaceVodDurationOnLoad,
	type VodDurationOrigin,
} from "../vodDurationPolicy";

/**
 * Duración del VOD con anuncios de IMA, por orden de eventos — PLAYER-592.
 *
 * El modelo repite, con las mismas políticas, lo que hace el flavour normal en Android
 * (sin la ventana de restauración de iOS) con la guarda de anuncio (`isPlayingAdRef`), el
 * fin del corte (`hasAdFinishedRef`), el contenido cargado (`isContentLoadedRef`) y la
 * duración del `VodProgressManager`:
 *
 * - `handleOnReceiveAdEvent`: `opensAdBreak` pone la guarda; `AD_BREAK_ENDED`,
 *   `ALL_ADS_COMPLETED`, `CONTENT_RESUME_REQUESTED` y `ERROR` la quitan y dan el corte
 *   por acabado.
 * - `handleOnProgress`: con la guarda puesta no hace nada; si no, `resolveVodDuration` y,
 *   con `prop`/`seekable` y el corte acabado, da el contenido por cargado.
 * - `handleOnLoad`: con la guarda puesta lo ignora; la primera vez fija la duración y,
 *   con el contenido ya cargado, `shouldReplaceVodDurationOnLoad` decide si la corrige.
 *
 * RFEF, «Croacia 1-2 España» (4:20) en la A15, con «Continuar viendo» pasado el mid-roll:
 * IMA manda `CONTENT_RESUME_REQUESTED` nada más arrancar (no hay pre-roll), luego el
 * mid-roll saltado, y entre su `CONTENT_PAUSE_REQUESTED` y su `STARTED` llegan ticks del
 * anuncio con `seekableDuration` de 10 s. La duración se quedaba en 0:10.
 */

const CONTENT_DURATION = 260;
const AD_DURATION = 10;

const CLOSES_AD_BREAK = new Set([
	"AD_BREAK_ENDED",
	"ALL_ADS_COMPLETED",
	"CONTENT_RESUME_REQUESTED",
	"ERROR",
]);

function createVodFlavourModel({ hasAds }: { hasAds: boolean }) {
	const state = {
		isPlayingAd: false,
		hasAdFinished: !hasAds,
		isContentLoaded: false,
		duration: 0,
		origin: null as VodDurationOrigin | null,
		/** `currentTime` que llega a la app (`onChangeCommonData`). */
		emittedTimes: [] as number[],
	};

	return {
		state,
		adEvent(event: string) {
			if (opensAdBreak(event)) {
				state.isPlayingAd = true;
			} else if (CLOSES_AD_BREAK.has(event)) {
				state.isPlayingAd = false;
				state.hasAdFinished = true;
			}
		},
		progress({
			currentTime,
			seekableDuration,
		}: {
			currentTime: number;
			seekableDuration: number;
		}) {
			if (state.isPlayingAd) {
				return;
			}
			const { duration, source } = resolveVodDuration({
				currentDuration: state.duration,
				propDuration: undefined,
				seekableDuration,
				canTrustSeekable: state.isContentLoaded || state.hasAdFinished,
			});
			if (source === "prop" || source === "seekable") {
				state.origin = source;
				if (!state.isContentLoaded && state.hasAdFinished) {
					state.isContentLoaded = true;
				}
			}
			if (duration > 0) {
				state.duration = duration;
			}
			state.emittedTimes.push(currentTime);
		},
		load({ duration }: { duration: number }) {
			if (state.isPlayingAd) {
				return;
			}
			if (!state.isContentLoaded) {
				state.duration = duration;
				state.origin = "load";
				state.isContentLoaded = true;
			} else if (
				shouldReplaceVodDurationOnLoad({ origin: state.origin, loadDuration: duration })
			) {
				state.duration = duration;
				state.origin = "load";
			}
		},
	};
}

const adTicks = (model: ReturnType<typeof createVodFlavourModel>, times: number[]) => {
	for (const currentTime of times) {
		model.progress({ currentTime, seekableDuration: AD_DURATION });
	}
};

const contentTicks = (model: ReturnType<typeof createVodFlavourModel>, times: number[]) => {
	for (const currentTime of times) {
		model.progress({ currentTime, seekableDuration: CONTENT_DURATION });
	}
};

describe("duración del VOD con IMA — orden de eventos (PLAYER-592)", () => {
	it("mid-roll saltado como primer corte: la duración es la del contenido, no la del anuncio", () => {
		const model = createVodFlavourModel({ hasAds: true });

		model.adEvent("LOADED");
		model.adEvent("CONTENT_RESUME_REQUESTED"); // sin pre-roll: nada más arrancar
		model.adEvent("CONTENT_PAUSE_REQUESTED"); // el mid-roll saltado
		adTicks(model, [0, 0.2, 0.5]);
		model.adEvent("STARTED");
		adTicks(model, [1, 5, 9.8]);
		model.adEvent("COMPLETED");
		model.adEvent("CONTENT_RESUME_REQUESTED");
		model.load({ duration: CONTENT_DURATION });
		contentTicks(model, [100, 101]);

		expect(model.state.duration).toBe(CONTENT_DURATION);
		// Los ticks del anuncio (currentTime ≈ 0) no llegan a la app como progreso.
		expect(model.state.emittedTimes).toEqual([100, 101]);
	});

	it("si un tick del anuncio se cuela antes de la pausa, el onLoad del contenido corrige la duración", () => {
		const model = createVodFlavourModel({ hasAds: true });

		model.adEvent("CONTENT_RESUME_REQUESTED");
		adTicks(model, [0]); // antes de CONTENT_PAUSE_REQUESTED: la guarda aún no está
		model.adEvent("CONTENT_PAUSE_REQUESTED");
		model.adEvent("STARTED");
		adTicks(model, [5]);
		model.adEvent("CONTENT_RESUME_REQUESTED");
		model.load({ duration: CONTENT_DURATION });
		contentTicks(model, [100]);

		expect(model.state.duration).toBe(CONTENT_DURATION);
	});

	describe("los demás cortes", () => {
		it("pre-roll: la duración del contenido llega con su onLoad", () => {
			const model = createVodFlavourModel({ hasAds: true });

			model.adEvent("LOADED");
			model.adEvent("CONTENT_PAUSE_REQUESTED");
			model.adEvent("STARTED");
			adTicks(model, [0, 3, 6]);
			model.adEvent("COMPLETED");
			model.adEvent("CONTENT_RESUME_REQUESTED");
			model.load({ duration: CONTENT_DURATION });
			contentTicks(model, [0.5, 1.5]);

			expect(model.state.duration).toBe(CONTENT_DURATION);
			expect(model.state.emittedTimes).toEqual([0.5, 1.5]);
		});

		it("pre-roll sin onLoad del contenido (Android 33): la duración sale del rango buscable tras el anuncio", () => {
			const model = createVodFlavourModel({ hasAds: true });

			model.adEvent("CONTENT_PAUSE_REQUESTED");
			model.adEvent("STARTED");
			adTicks(model, [2]);
			model.adEvent("CONTENT_RESUME_REQUESTED");
			contentTicks(model, [0.5]);

			expect(model.state.duration).toBe(CONTENT_DURATION);
			expect(model.state.isContentLoaded).toBe(true);
		});

		it("mid-roll cruzado con la barra: conserva la duración del onLoad", () => {
			const model = createVodFlavourModel({ hasAds: true });

			model.adEvent("CONTENT_RESUME_REQUESTED");
			model.load({ duration: CONTENT_DURATION });
			contentTicks(model, [0, 1, 2]);
			// seek con la barra más allá del corte
			model.adEvent("CONTENT_PAUSE_REQUESTED");
			adTicks(model, [0]);
			model.adEvent("STARTED");
			adTicks(model, [4]);
			model.adEvent("CONTENT_RESUME_REQUESTED");
			contentTicks(model, [120]);

			expect(model.state.duration).toBe(CONTENT_DURATION);
			expect(model.state.emittedTimes).toEqual([0, 1, 2, 120]);
		});

		it("post-roll: conserva la duración y no manda el progreso del anuncio", () => {
			const model = createVodFlavourModel({ hasAds: true });

			model.adEvent("CONTENT_RESUME_REQUESTED");
			model.load({ duration: CONTENT_DURATION });
			contentTicks(model, [259, 260]);
			model.adEvent("CONTENT_PAUSE_REQUESTED");
			adTicks(model, [0]);
			model.adEvent("STARTED");
			adTicks(model, [3]);
			model.adEvent("CONTENT_RESUME_REQUESTED");
			model.adEvent("ALL_ADS_COMPLETED");

			expect(model.state.duration).toBe(CONTENT_DURATION);
			expect(model.state.emittedTimes).toEqual([259, 260]);
		});

		it("sin anuncios: se queda la duración del onLoad", () => {
			const model = createVodFlavourModel({ hasAds: false });

			model.load({ duration: CONTENT_DURATION });
			contentTicks(model, [0, 1]);

			expect(model.state.duration).toBe(CONTENT_DURATION);
			expect(model.state.origin).toBe("load");
		});
	});
});
