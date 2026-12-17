import type { OnReceiveAdEventData } from "../../../../../types/events";
import { nextAdOverlayState, type AdOverlayState } from "../adOverlayState";

const ev = (event: string, data?: object) => ({ event, data }) as OnReceiveAdEventData;
const run = (...events: OnReceiveAdEventData[]) =>
	events.reduce<AdOverlayState | null>(nextAdOverlayState, null);

describe("nextAdOverlayState: posición, total y tiempo restante del anuncio", () => {
	it("iOS: números, y el progreso en segundos", () => {
		const started = ev("STARTED", { adPosition: 1, totalAds: 2, duration: 19 });
		expect(run(started)).toEqual({ position: 1, total: 2, remainingSeconds: 19 });
		expect(run(started, ev("AD_PROGRESS", { currentTime: 6.4, duration: 19.2 }))).toEqual({
			position: 1,
			total: 2,
			remainingSeconds: 13,
		});
	});

	it("Android: cadenas, y el progreso en milisegundos", () => {
		const started = ev("STARTED", { adPosition: "2", totalAds: "2", duration: "24.0" });
		expect(run(started, ev("AD_PROGRESS", { position: "4000", duration: "24000" }))).toEqual({
			position: 2,
			total: 2,
			remainingSeconds: 20,
		});
	});

	it("dentro del mismo segundo no cambia, para no repintar", () => {
		const state = run(ev("STARTED", { adPosition: 1, totalAds: 1, duration: 10 }));
		const a = nextAdOverlayState(state, ev("AD_PROGRESS", { currentTime: 3.1, duration: 10 }));
		expect(nextAdOverlayState(a, ev("AD_PROGRESS", { currentTime: 3.4, duration: 10 }))).toBe(
			a
		);
	});

	it("nunca baja de cero", () => {
		expect(
			run(ev("STARTED", {}), ev("AD_PROGRESS", { currentTime: 10.3, duration: 10 }))
		).toEqual({ position: undefined, total: undefined, remainingSeconds: 0 });
	});

	it("sin duración ni datos, el anuncio sale sin ellos", () => {
		expect(run(ev("STARTED"))).toEqual({
			position: undefined,
			total: undefined,
			remainingSeconds: undefined,
		});
		expect(run(ev("STARTED"), ev("AD_PROGRESS"))?.remainingSeconds).toBeUndefined();
	});

	it("se vacía al acabar el corte, y un progreso suelto no lo vuelve a llenar", () => {
		const started = ev("STARTED", { adPosition: 1, totalAds: 1, duration: 10 });
		expect(run(started, ev("CONTENT_RESUME_REQUESTED"))).toBeNull();
		expect(run(started, ev("ERROR"))).toBeNull();
		expect(run(ev("AD_PROGRESS", { currentTime: 1, duration: 10 }))).toBeNull();
	});
});
