import { ContentEndGate } from "../contentEndGate";

describe("ContentEndGate: el fin del contenido espera al post-roll", () => {
	beforeEach(() => jest.useFakeTimers());
	afterEach(() => jest.useRealTimers());

	it("sin post-roll pendiente, el fin sale al momento", () => {
		const run = jest.fn();
		new ContentEndGate().hold(run, false);
		expect(run).toHaveBeenCalledTimes(1);
	});

	it("con post-roll, sale cuando acaba y una sola vez", () => {
		const run = jest.fn();
		const gate = new ContentEndGate();
		gate.hold(run, true);
		expect(run).not.toHaveBeenCalled();
		gate.onAdStarted();
		jest.advanceTimersByTime(60_000);
		expect(run).not.toHaveBeenCalled();
		gate.onAdsFinished();
		gate.onAdsFinished();
		jest.advanceTimersByTime(60_000);
		expect(run).toHaveBeenCalledTimes(1);
	});

	it("si el post-roll no llega, sale a los 8 s", () => {
		const run = jest.fn();
		new ContentEndGate().hold(run, true);
		jest.advanceTimersByTime(7_999);
		expect(run).not.toHaveBeenCalled();
		jest.advanceTimersByTime(1);
		expect(run).toHaveBeenCalledTimes(1);
	});

	it("cancelado (se cierra el reproductor o cambia el contenido), no sale", () => {
		const run = jest.fn();
		const gate = new ContentEndGate();
		gate.hold(run, true);
		gate.cancel();
		jest.advanceTimersByTime(60_000);
		gate.onAdsFinished();
		expect(run).not.toHaveBeenCalled();
	});

	it("un corte que acaba sin fin retenido no hace nada", () => {
		expect(() => new ContentEndGate().onAdsFinished()).not.toThrow();
	});
});
