jest.mock("react-native", () => ({ Platform: { OS: "ios" } }), { virtual: true });
jest.mock("../../../types", () => jest.requireActual("../../../types/enums"));

import { DVRProgressManagerClass } from "../../../core/progress/dvrProgressManager";
import { CastDvrStart, SEEK_WAIT_MS, START_CHECK_MS, WINDOW_START_SECONDS } from "../castDvrStart";

const END = 85_800;

/** El orden de CastFlavour: reset() al cargar y, en cada progreso, estas llamadas. */
function setup({ keepRequested = false } = {}) {
	let time = 1_000;
	const onSeekRequest = jest.fn();
	const manager = new DVRProgressManagerClass({ onSeekRequest });
	const start = new CastDvrStart(() => time);
	manager.reset();
	start.reset();
	const progress = async (
		currentTime: number,
		{ handled = false, guarded = false, after = 1_000, end = END } = {}
	) => {
		time += after;
		const tuple = { currentTime, seekableDuration: end };
		if (start.waitsForPosition(tuple, keepRequested)) return;
		if (start.shouldKeep(tuple, keepRequested)) manager.cancelDeferredGoToLive();
		await manager.updatePlayerData({
			currentTime,
			duration: end,
			seekableRange: { start: 0, end },
			isBuffering: false,
			isPaused: false,
		});
		if (
			start.shouldGoLive(tuple, {
				seeking: manager.isPendingLiveEdgeSeek,
				guarded,
				handled,
			})
		)
			manager.goToLive();
	};
	// onLoad del flavour de Cast, que en iOS llega antes que el progreso.
	const onLoad = () => manager.cancelDeferredGoToLive();
	return { manager, onSeekRequest, start, progress, onLoad };
}

describe("castDvrStart (PLAYER-600)", () => {
	it("tras una carga, un solo salto al directo", async () => {
		const { onSeekRequest, progress } = setup();
		await progress(0);
		await progress(1);
		expect(onSeekRequest).toHaveBeenCalledTimes(1);
		expect(onSeekRequest).toHaveBeenCalledWith(END);
	});

	it("si onLoad llega antes y lo cancela (iOS), también salta", async () => {
		const { onSeekRequest, progress, onLoad } = setup();
		onLoad();
		await progress(2);
		await progress(3);
		expect(onSeekRequest).toHaveBeenCalledTimes(1);
		expect(onSeekRequest).toHaveBeenCalledWith(END);
	});

	it("si la tele no hace caso del salto mientras carga, se repite una vez", async () => {
		const { onSeekRequest, progress } = setup();
		await progress(0);
		await progress(1);
		expect(onSeekRequest).toHaveBeenCalledTimes(1);
		await progress(4, { after: SEEK_WAIT_MS });
		await progress(5);
		expect(onSeekRequest).toHaveBeenCalledTimes(2);
	});

	it("si la tele llega al directo y vuelve atrás, lo corrige el vigilante", async () => {
		const { onSeekRequest, progress } = setup();
		await progress(0);
		await progress(END - 2);
		await progress(0, { guarded: true });
		expect(onSeekRequest).toHaveBeenCalledTimes(1);
	});

	it("y si el primer progreso aún trae la posición del contenido anterior", async () => {
		const { onSeekRequest, progress, onLoad } = setup();
		onLoad();
		await progress(140);
		expect(onSeekRequest).not.toHaveBeenCalled();
		await progress(1);
		expect(onSeekRequest).toHaveBeenCalledTimes(1);
	});

	it("al unirse a lo que suena, la tele no se mueve y se sabe por detrás", async () => {
		const { manager, onSeekRequest, start, progress } = setup({ keepRequested: true });
		await progress(END - 7_200);
		await progress(END - 7_199);
		expect(onSeekRequest).not.toHaveBeenCalled();
		expect(start.holdsPosition()).toBe(true);
		expect(manager.isLiveEdgePosition).toBe(false);
	});

	it("al unirse, un 0 que aún no es la posición no decide nada", async () => {
		const { onSeekRequest, start, progress } = setup({ keepRequested: true });
		expect(start.holdsPosition(true)).toBe(true);
		await progress(0);
		await progress(END - 41);
		expect(onSeekRequest).not.toHaveBeenCalled();
		expect(start.holdsPosition()).toBe(true);
	});

	it("una carga nueva después de unirse empieza en directo", async () => {
		const { manager, onSeekRequest, start, progress } = setup({ keepRequested: true });
		await progress(END - 7_200);
		manager.reset();
		start.reset();
		await progress(1);
		expect(onSeekRequest).toHaveBeenCalledTimes(1);
	});

	it("al unirse a una carga a medias, al inicio de la ventana, va al directo", async () => {
		const { onSeekRequest, start, progress } = setup({ keepRequested: true });
		await progress(WINDOW_START_SECONDS);
		expect(start.holdsPosition(true)).toBe(false);
		expect(onSeekRequest).toHaveBeenCalledTimes(1);
	});

	it.each([
		["la tele ya va en directo", END - 8, {}],
		["la ventana es corta", 5, { end: 40 }],
		["el usuario se ha movido o quiere el inicio del programa", 5, { handled: true }],
	])("sin el salto armado, no lo pide si %s", async (_, position, options) => {
		const { onSeekRequest, progress, onLoad } = setup();
		onLoad();
		await progress(position, options);
		expect(onSeekRequest).not.toHaveBeenCalled();
	});

	it("pasados los primeros segundos, volver al inicio es cosa del usuario", async () => {
		const { onSeekRequest, progress, onLoad } = setup();
		onLoad();
		await progress(END - 8);
		await progress(3, { after: START_CHECK_MS + 1 });
		expect(onSeekRequest).not.toHaveBeenCalled();
	});
});
