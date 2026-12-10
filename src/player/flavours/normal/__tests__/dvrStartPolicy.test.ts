import { shouldArmInitialGoToLive } from "../dvrStartPolicy";

/**
 * Arranque de un directo con DVR en el flavour normal — PLAYER-588.
 *
 * En la primera carga, `onSourceChanged` llama a `dvrProgressManager.reset()` antes de que el
 * `useEffect` cree el gestor, así que el goToLive diferido no se armaba nunca. El flavour lo pide
 * al crear el gestor (`initialGoToLive`), solo en iOS.
 */
describe("dvrStartPolicy — shouldArmInitialGoToLive", () => {
	it("en iOS arma el goToLive inicial", () => {
		expect(shouldArmInitialGoToLive("ios")).toBe(true);
	});

	it("en Android no: ExoPlayer ya arranca en el directo y su reposo es el calibrado", () => {
		expect(shouldArmInitialGoToLive("android")).toBe(false);
	});

	it("en el resto de plataformas tampoco", () => {
		expect(shouldArmInitialGoToLive("web")).toBe(false);
		expect(shouldArmInitialGoToLive("windows")).toBe(false);
	});
});
