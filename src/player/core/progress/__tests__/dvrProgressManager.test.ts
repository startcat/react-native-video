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

/**
 * «Ir al directo» en pausa — PLAYER-593.
 *
 * `goToLive` pone `_pendingLiveEdgeSeek` y, mientras sigue puesto, el progreso es el borde.
 * Solo se quitaba al llegar a menos de 15 s del borde (comprobación que no se hacía en pausa)
 * o al arrastrar la barra. Con «Ir al directo» en pausa, 25 s en pausa y 12 × −10 s, el
 * gestor seguía dando retraso 0 y «en el borde», también al reanudar.
 *
 * Los dos reproductores dan el tiempo referido al inicio de la ventana. En pausa con la
 * ventana deslizándose, ExoPlayer manda ticks con la posición bajando; AVPlayer (iOS, con
 * `RCTLiveTimeBase`) solo manda tick cuando el tiempo salta, es decir, tras un seek.
 */
describe("DVRProgressManagerClass — «Ir al directo» en pausa (PLAYER-593)", () => {
	beforeEach(() => {
		jest.useFakeTimers();
		jest.setSystemTime(NOW);
	});

	afterEach(() => {
		jest.useRealTimers();
	});

	const lastEmitted = (onProgressUpdate: jest.Mock) => onProgressUpdate.mock.calls.at(-1)?.[0];

	it("Android: tras 25 s en pausa y 12 × −10 s el retraso es 145 s y no está en el borde, también al reanudar", async () => {
		const { manager, onSeekRequest, onProgressUpdate, tick } = createManager();
		await tick({ currentTime: WINDOW - 130 });
		await tick({ currentTime: WINDOW - 130, isPaused: true });

		manager.goToLive();
		expect(onSeekRequest).toHaveBeenLastCalledWith(WINDOW);
		await tick({ currentTime: WINDOW, isPaused: true }); // el seek llega en pausa

		// 25 s en pausa: la ventana avanza y la posición en ella baja.
		for (let second = 1; second <= 25; second++) {
			jest.advanceTimersByTime(1000);
			await tick({ currentTime: WINDOW - second, isPaused: true });
		}
		expect(manager.liveEdgeOffset).toBeCloseTo(25, 0);
		expect(manager.isLiveEdgePosition).toBe(false);

		for (let i = 0; i < 12; i++) {
			manager.skipBackward(10);
			await tick({ currentTime: onSeekRequest.mock.calls.at(-1)?.[0], isPaused: true });
		}
		expect(manager.liveEdgeOffset).toBeCloseTo(145, 0);
		expect(manager.isLiveEdgePosition).toBe(false);
		expect(lastEmitted(onProgressUpdate).liveEdgeOffset).toBeCloseTo(145, 0);
		expect(lastEmitted(onProgressUpdate).isLiveEdgePosition).toBe(false);

		// Reanudar: a 1x la posición en la ventana se mantiene.
		const position = onSeekRequest.mock.calls.at(-1)?.[0];
		await tick({ currentTime: position });
		jest.advanceTimersByTime(1000);
		await tick({ currentTime: position });
		expect(manager.liveEdgeOffset).toBeCloseTo(145, 0);
		expect(manager.isLiveEdgePosition).toBe(false);
	});

	it("iOS: sin ticks durante la pausa, tras 25 s y 12 × −10 s no da retraso 0 ni «en el borde»", async () => {
		const { manager, onSeekRequest, onProgressUpdate, tick } = createManager();
		await tick({ currentTime: WINDOW - 130 });
		await tick({ currentTime: WINDOW - 130, isPaused: true });

		manager.goToLive();
		await tick({ currentTime: WINDOW, isPaused: true }); // tick del salto de tiempo
		jest.advanceTimersByTime(25_000);

		for (let i = 0; i < 12; i++) {
			manager.skipBackward(10);
			await tick({ currentTime: onSeekRequest.mock.calls.at(-1)?.[0], isPaused: true });
		}
		// El primer −10 s parte de la última posición conocida (el borde de hace 25 s), que
		// en tiempo de ventana es 10 s antes del borde actual: el player queda a 120 s.
		expect(manager.liveEdgeOffset).toBeCloseTo(120, 0);
		expect(manager.isLiveEdgePosition).toBe(false);
		expect(lastEmitted(onProgressUpdate).isLiveEdgePosition).toBe(false);

		await tick({ currentTime: WINDOW - 120 });
		expect(manager.liveEdgeOffset).toBeCloseTo(120, 0);
		expect(manager.isLiveEdgePosition).toBe(false);
	});

	it("en pausa, el seek al borde se confirma al llegar y el retraso crece con la pausa", async () => {
		const { manager, tick } = createManager();
		await tick({ currentTime: WINDOW - 130 });
		await tick({ currentTime: WINDOW - 130, isPaused: true });

		manager.goToLive();
		await tick({ currentTime: WINDOW, isPaused: true });
		expect(manager.isPendingLiveEdgeSeek).toBe(false);

		jest.advanceTimersByTime(25_000);
		expect(manager.liveEdgeOffset).toBeCloseTo(25, 0);
		expect(manager.isLiveEdgePosition).toBe(false);
	});

	it("un −10 s justo después de «Ir al directo» en pausa, antes de que llegue el seek, ya no da el borde", async () => {
		const { manager, onProgressUpdate, tick } = createManager();
		await tick({ currentTime: WINDOW - 130 });
		await tick({ currentTime: WINDOW - 130, isPaused: true });

		manager.goToLive();
		manager.skipBackward(10);

		expect(manager.isPendingLiveEdgeSeek).toBe(false);
		expect(lastEmitted(onProgressUpdate).liveEdgeOffset).toBeGreaterThan(15);
		expect(lastEmitted(onProgressUpdate).isLiveEdgePosition).toBe(false);
	});

	describe("«Ir al directo» reproduciendo no cambia", () => {
		it("mientras el seek no llega da el borde, y al llegar lo confirma", async () => {
			const { manager, onSeekRequest, tick } = createManager();
			await tick({ currentTime: WINDOW - 120 });

			manager.goToLive();
			expect(onSeekRequest).toHaveBeenLastCalledWith(WINDOW);

			// Ticks con la posición de antes del seek: el flag no se quita antes de llegar.
			await tick({ currentTime: WINDOW - 120 });
			await tick({ currentTime: WINDOW - 119 });
			expect(manager.isPendingLiveEdgeSeek).toBe(true);
			expect(manager.liveEdgeOffset).toBe(0);
			expect(manager.isLiveEdgePosition).toBe(true);

			await tick({ currentTime: WINDOW - 1 });
			expect(manager.isPendingLiveEdgeSeek).toBe(false);
			expect(manager.liveEdgeOffset).toBeCloseTo(1, 3);
			expect(manager.isLiveEdgePosition).toBe(true);
		});

		it("un +10 s que sigue yendo al borde no cancela el seek en tránsito", async () => {
			const { manager, tick } = createManager();
			await tick({ currentTime: WINDOW - 8 });

			manager.goToLive();
			manager.skipForward(10);

			expect(manager.isPendingLiveEdgeSeek).toBe(true);
		});

		it("un −10 s antes de llegar cancela el seek al borde y el progreso sigue al player", async () => {
			const { manager, onSeekRequest, tick } = createManager();
			await tick({ currentTime: WINDOW - 120 });

			manager.goToLive();
			manager.skipBackward(10);
			expect(manager.isPendingLiveEdgeSeek).toBe(false);

			await tick({ currentTime: onSeekRequest.mock.calls.at(-1)?.[0] });
			expect(manager.liveEdgeOffset).toBeCloseTo(130, 0);
			expect(manager.isLiveEdgePosition).toBe(false);
		});
	});
});
