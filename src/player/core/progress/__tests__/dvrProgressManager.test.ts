jest.mock("react-native", () => ({ Platform: { OS: "ios" } }), { virtual: true });
jest.mock("../../../types", () => jest.requireActual("../../../types/enums"));

import { DVRProgressManagerClass } from "../dvrProgressManager";
import { DVR_PLAYBACK_TYPE } from "../types/enums";

/**
 * DVR en iOS sin `?start=` — PLAYER-588.
 *
 * El gestor trabaja con el tiempo del reproductor referido al inicio de la ventana buscable
 * (lo que da ExoPlayer y, desde PLAYER-588, también RCTVideo en iOS): `currentTime` va de 0 a
 * `seekableDuration` y el flavour pasa `seekableRange: { start: 0, end: seekableDuration }`.
 */

const NOW = 1_800_000_000_000;
const WINDOW = 282; // s: rango buscable de AVPlayer con la playlist de 300 s del canal de prueba

type Tick = { currentTime: number; end?: number; isPaused?: boolean };

const createManager = (options: Record<string, unknown> = {}) => {
	const onSeekRequest = jest.fn();
	const onProgressUpdate = jest.fn();
	const manager = new DVRProgressManagerClass({
		onSeekRequest,
		onProgressUpdate,
		...options,
	});
	const tick = ({ currentTime, end = WINDOW, isPaused = false }: Tick) =>
		manager.updatePlayerData({
			currentTime,
			duration: end,
			seekableRange: { start: 0, end },
			isBuffering: false,
			isPaused,
		});
	return { manager, onSeekRequest, onProgressUpdate, tick };
};

describe("DVRProgressManagerClass — goToLive en la primera carga (PLAYER-588)", () => {
	beforeEach(() => {
		jest.useFakeTimers();
		jest.setSystemTime(NOW);
	});

	afterEach(() => {
		jest.useRealTimers();
	});

	it("con initialGoToLive, el primer dato válido lleva al borde aunque no haya habido reset()", async () => {
		const { onSeekRequest, tick } = createManager({ initialGoToLive: true });

		await tick({ currentTime: 0 });

		expect(onSeekRequest).toHaveBeenCalledTimes(1);
		expect(onSeekRequest).toHaveBeenCalledWith(WINDOW);
	});

	it("el goToLive inicial se hace una sola vez", async () => {
		const { onSeekRequest, tick } = createManager({ initialGoToLive: true });

		await tick({ currentTime: 0 });
		await tick({ currentTime: WINDOW - 2 });
		await tick({ currentTime: WINDOW - 1 });

		expect(onSeekRequest).toHaveBeenCalledTimes(1);
	});

	it("sin initialGoToLive no hay seek al crear el gestor (Android y Cast no cambian)", async () => {
		const { onSeekRequest, tick } = createManager();

		await tick({ currentTime: 0 });
		await tick({ currentTime: 1 });

		expect(onSeekRequest).not.toHaveBeenCalled();
	});

	it("en modo PROGRAM el goToLive inicial no se ejecuta", async () => {
		const { onSeekRequest, tick } = createManager({
			initialGoToLive: true,
			playbackType: DVR_PLAYBACK_TYPE.PROGRAM,
		});

		await tick({ currentTime: 0 });

		expect(onSeekRequest).not.toHaveBeenCalled();
	});

	it("checkInitialSeek con programa restringido cancela el goToLive inicial y va a 0", async () => {
		const { manager, onSeekRequest, tick } = createManager({ initialGoToLive: true });

		manager.checkInitialSeek("player", true);
		await tick({ currentTime: WINDOW - 3 });
		jest.advanceTimersByTime(300);

		expect(onSeekRequest).toHaveBeenCalledTimes(1);
		expect(onSeekRequest).toHaveBeenCalledWith(0);
	});

	it("cancelDeferredGoToLive() quita el goToLive inicial antes del primer dato (falso VOD)", async () => {
		const { manager, onSeekRequest, tick } = createManager({ initialGoToLive: true });

		manager.cancelDeferredGoToLive();
		await tick({ currentTime: 0 });
		await tick({ currentTime: 1 });

		expect(onSeekRequest).not.toHaveBeenCalled();
	});

	it("reset() sigue armando el goToLive diferido (cambio de fuente)", async () => {
		const { manager, onSeekRequest, tick } = createManager();

		manager.reset();
		await tick({ currentTime: 0 });

		expect(onSeekRequest).toHaveBeenCalledWith(WINDOW);
	});
});

/**
 * Contrato con el nativo, no el arreglo: estas cuentas ya salían así antes de PLAYER-588 y el
 * gestor no cambia. Lo que cambia es que iOS ya manda el tiempo referido a la ventana; esa
 * conversión solo la cubren los tests de Swift (`ios/Tests/LiveTimeBaseTests.swift`) y la prueba
 * en el iPad. Aquí queda fijado lo que el gestor espera recibir.
 */
describe("DVRProgressManagerClass — contrato: tiempo referido al inicio de la ventana", () => {
	beforeEach(() => {
		jest.useFakeTimers();
		jest.setSystemTime(NOW);
	});

	afterEach(() => {
		jest.useRealTimers();
	});

	it("en reposo cerca del borde el desfase es lo que falta hasta el final de la ventana", async () => {
		const { manager, tick } = createManager();

		await tick({ currentTime: WINDOW - 2 });

		expect(manager.liveEdgeOffset).toBeCloseTo(2, 3);
		expect(manager.isLiveEdgePosition).toBe(true);
	});

	it("−10 s tres veces retrocede 30 s y deja de estar en el borde; goToLive vuelve al final", async () => {
		const { manager, onSeekRequest, tick } = createManager();
		let position = WINDOW - 2;
		await tick({ currentTime: position });

		for (let i = 0; i < 3; i++) {
			manager.skipBackward(10);
			const target = onSeekRequest.mock.calls.at(-1)?.[0];
			expect(target).toBeCloseTo(position - 10, 3);
			position = target;
			await tick({ currentTime: position });
		}

		expect(manager.liveEdgeOffset).toBeCloseTo(32, 3);
		expect(manager.isLiveEdgePosition).toBe(false);

		manager.goToLive();
		expect(onSeekRequest).toHaveBeenLastCalledWith(WINDOW);
	});

	it("la barra lleva donde se suelta: el timestamp se pasa a tiempo de ventana", async () => {
		const { manager, onSeekRequest, tick } = createManager();
		await tick({ currentTime: WINDOW - 2 });

		// Soltar la barra a 120 s del borde.
		const released = NOW - 120 * 1000;
		manager.onSliderSlidingStart();
		manager.seekToTime(released);
		manager.onSliderSlidingComplete();

		expect(onSeekRequest).toHaveBeenCalledTimes(1);
		expect(onSeekRequest.mock.calls[0][0]).toBeCloseTo(WINDOW - 120, 3);
	});

	it("con la ventana anclada (EITB, ?start=) el tiempo de ventana es el del item: mismas cuentas", async () => {
		// Con `?start=` el inicio del rango buscable de AVPlayer se queda en 0 y la ventana crece:
		// restar ese inicio no cambia nada. Tras 10 min, la ventana es de 610 s y el player va a 2 s.
		const { manager, onSeekRequest, tick } = createManager();
		const anchored = 610;
		await tick({ currentTime: anchored - 2, end: anchored });

		expect(manager.liveEdgeOffset).toBeCloseTo(2, 3);

		manager.skipBackward(10);
		expect(onSeekRequest).toHaveBeenLastCalledWith(anchored - 12);

		manager.goToLive();
		expect(onSeekRequest).toHaveBeenLastCalledWith(anchored);
	});
});
