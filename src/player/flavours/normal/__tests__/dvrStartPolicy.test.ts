import { DVR_PLAYBACK_TYPE } from "../../../core/progress/types/enums";
import { shouldArmInitialGoToLive, shouldCancelInitialGoToLiveOnLoad } from "../dvrStartPolicy";

/**
 * Arranque de un directo con DVR en el flavour normal — PLAYER-588.
 *
 * En la primera carga, `onSourceChanged` llama a `dvrProgressManager.reset()` antes de que el
 * `useEffect` cree el gestor, así que el goToLive diferido no se armaba nunca. El flavour lo pide
 * al crear el gestor (`initialGoToLive`, una vez por montaje): solo en iOS, solo en modo WINDOW y
 * nunca en un falso VOD.
 */
describe("dvrStartPolicy — shouldArmInitialGoToLive", () => {
	it("en iOS, en modo WINDOW, arma el goToLive inicial", () => {
		expect(
			shouldArmInitialGoToLive({ platformOS: "ios", playbackType: DVR_PLAYBACK_TYPE.WINDOW })
		).toBe(true);
	});

	it("en iOS sin modo todavía (el gestor empieza en WINDOW) también", () => {
		expect(shouldArmInitialGoToLive({ platformOS: "ios" })).toBe(true);
	});

	it("en Android no: ExoPlayer ya arranca en el directo y su reposo es el calibrado", () => {
		expect(shouldArmInitialGoToLive({ platformOS: "android" })).toBe(false);
	});

	it("en el resto de plataformas tampoco", () => {
		expect(shouldArmInitialGoToLive({ platformOS: "web" })).toBe(false);
		expect(shouldArmInitialGoToLive({ platformOS: "windows" })).toBe(false);
	});

	it("en modo PROGRAM no: el seek al inicio del programa lo hace checkInitialSeek", () => {
		expect(
			shouldArmInitialGoToLive({ platformOS: "ios", playbackType: DVR_PLAYBACK_TYPE.PROGRAM })
		).toBe(false);
	});

	it("en modo PLAYLIST no", () => {
		expect(
			shouldArmInitialGoToLive({
				platformOS: "ios",
				playbackType: DVR_PLAYBACK_TYPE.PLAYLIST,
			})
		).toBe(false);
	});

	it("en un falso VOD no: es un tramo cerrado y debe empezar donde empieza", () => {
		expect(shouldArmInitialGoToLive({ platformOS: "ios", isFakeVOD: true })).toBe(false);
	});
});

/**
 * Si los manifests llegan después de montar el player, el gestor se crea sin fuente y no sabe si
 * es un falso VOD (y `reset()` en `onSourceChanged` lo arma igual). `handleOnLoad` lo cancela.
 */
describe("dvrStartPolicy — shouldCancelInitialGoToLiveOnLoad", () => {
	it("cancela en un falso VOD con DVR", () => {
		expect(shouldCancelInitialGoToLiveOnLoad({ isDVR: true, isFakeVOD: true })).toBe(true);
	});

	it("no cancela en un directo con DVR", () => {
		expect(shouldCancelInitialGoToLiveOnLoad({ isDVR: true, isFakeVOD: false })).toBe(false);
		expect(shouldCancelInitialGoToLiveOnLoad({ isDVR: true })).toBe(false);
	});

	it("sin DVR no hay nada que cancelar", () => {
		expect(shouldCancelInitialGoToLiveOnLoad({ isDVR: false, isFakeVOD: true })).toBe(false);
	});
});
