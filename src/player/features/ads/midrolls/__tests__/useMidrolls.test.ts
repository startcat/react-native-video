import { useMidrolls, type UseMidrollsOptions } from "../useMidrolls";

// El fork no tiene con qué montar un componente: el hook se llama una vez, con un React que no repinta.
jest.mock("react", () => ({
	useRef: (current: unknown) => ({ current }),
	useCallback: (fn: unknown) => fn,
	useEffect: () => undefined,
	useState: (value: unknown) => [value, () => undefined],
}));
jest.mock("react-native", () => ({ Platform: { OS: "ios" } }));

const CUES = [0, 1200, 2400, 3600, -1];

function makeHook(over: Partial<UseMidrollsOptions> = {}) {
	const content = { key: "capitulo-1" };
	const resolveAdBreak = jest.fn();
	// eslint-disable-next-line react-hooks/rules-of-hooks
	const hook = useMidrolls({
		midrolls: { allowed: true },
		getContentKey: () => content.key,
		getStartPosition: () => 0,
		resolveAdBreak,
		...over,
	});
	const emit = (event: string, data?: Record<string, unknown>) =>
		hook.onAdEvent({ event, data } as never);
	emit("AD_CUE_POINTS", { cuePoints: CUES });
	return { hook, emit, resolveAdBreak, content };
}

describe("useMidrolls en iOS: el fin del contenido retenido por el post-roll", () => {
	beforeEach(() => jest.useFakeTimers());
	afterEach(() => jest.useRealTimers());

	it("sale al acabar el post-roll", () => {
		const { hook, emit } = makeHook();
		const end = jest.fn();
		hook.onContentTime(4776);
		hook.onContentEnd(end);
		emit("STARTED", { timeOffset: -1 });
		jest.advanceTimersByTime(60_000);
		expect(end).not.toHaveBeenCalled();
		emit("CONTENT_RESUME_REQUESTED");
		expect(end).toHaveBeenCalledTimes(1);
	});

	it("sale al momento si el reproductor descarta el post-roll (AirPlay)", () => {
		const { hook, emit } = makeHook();
		const end = jest.fn();
		hook.onContentTime(4776);
		hook.onContentEnd(end);
		emit("AD_BREAK_DROPPED", { timeOffset: -1 });
		expect(end).toHaveBeenCalledTimes(1);
	});

	it("un mid-roll descartado no lo suelta", () => {
		const { hook, emit } = makeHook();
		const end = jest.fn();
		hook.onContentTime(4776);
		hook.onContentEnd(end);
		emit("AD_BREAK_DROPPED", { timeOffset: 3600 });
		expect(end).not.toHaveBeenCalled();
	});

	it("si se retrocede mientras se espera, ya no sale", () => {
		const { hook } = makeHook();
		const end = jest.fn();
		hook.onContentTime(4776);
		hook.onContentEnd(end);
		hook.getSeekAdBreak(4766);
		hook.onContentTime(4767);
		jest.advanceTimersByTime(60_000);
		expect(end).not.toHaveBeenCalled();
	});

	it("un salto al final, o una lectura atrasada, no lo cancela", () => {
		const { hook } = makeHook();
		const end = jest.fn();
		hook.onContentTime(900);
		hook.getSeekAdBreak(4777);
		hook.onContentEnd(end);
		hook.onContentTime(4776.4);
		hook.getSeekAdBreak(4777);
		jest.advanceTimersByTime(8_000);
		expect(end).toHaveBeenCalledTimes(1);
	});

	it("con otro contenido ya puesto, no sale", () => {
		const { hook, emit, content } = makeHook();
		const end = jest.fn();
		hook.onContentTime(4776);
		hook.onContentEnd(end);
		content.key = "capitulo-2";
		emit("STARTED", { timeOffset: 0 });
		emit("CONTENT_RESUME_REQUESTED");
		jest.advanceTimersByTime(60_000);
		expect(end).not.toHaveBeenCalled();
	});
});
