import { VideoEventsAdapter } from "../VideoEventsAdapter";

jest.mock(
	"@overon/react-native-overon-player-analytics-plugins",
	() => ({
		PlayerAnalyticsEvents: jest.fn(),
		createHandlerError: (code: string) => new Error(code),
	}),
	{ virtual: true }
);

const buildAnalyticsEvents = () => ({ on: jest.fn() });

const buildPluginV2 = () => ({
	name: "adobe",
	version: "0.0.0",
	on: jest.fn(),
	destroy: jest.fn(),
});

describe("plugins registrados con la sesion ya abierta (EITB-1702)", () => {
	// El host puede recrear los plugins en mitad de la reproduccion (react-query
	// entrega un `data` nuevo). onCreatePlaybackSession solo se emitio una vez, asi
	// que los plugins nuevos no sabian que habia una sesion en curso.
	it("reciben onCreatePlaybackSession al registrarse si la sesion ya ha arrancado", () => {
		const adapter = new VideoEventsAdapter(buildAnalyticsEvents() as never);
		adapter.onLoadStart({} as never);

		const tardio = buildPluginV2();
		adapter.primeLateRegisteredPlugins([tardio as never]);

		expect(tardio.on).toHaveBeenCalledWith("onCreatePlaybackSession", undefined);
	});

	it("no hace nada si la sesion aun no ha arrancado", () => {
		const adapter = new VideoEventsAdapter(buildAnalyticsEvents() as never);

		const tardio = buildPluginV2();
		adapter.primeLateRegisteredPlugins([tardio as never]);

		expect(tardio.on).not.toHaveBeenCalled();
	});

	it("tolera plugins legacy sin on()", () => {
		const adapter = new VideoEventsAdapter(buildAnalyticsEvents() as never);
		adapter.onLoadStart({} as never);

		const legacy = { name: "legacy", version: "1" };
		expect(() => adapter.primeLateRegisteredPlugins([legacy as never])).not.toThrow();
	});
});

/*
 * PLAYER-580: un plugin que llega con el video en marcha tiene que empezar a
 * medir sin esperar a la siguiente pausa. Bus de prueba: reparte cada evento
 * del adaptador a los plugins registrados, como PlayerAnalyticsEvents.
 */

type FakePlugin = ReturnType<typeof buildPluginV2>;

const buildBus = () => {
	const plugins: FakePlugin[] = [];
	return {
		addPlugin: (plugin: FakePlugin) => plugins.push(plugin),
		on: jest.fn((event: string, payload: unknown) =>
			plugins.forEach(plugin => plugin.on(event, payload))
		),
	};
};

type Bus = ReturnType<typeof buildBus>;

const loadData = (durationSec: number) =>
	({
		duration: durationSec,
		currentTime: 0,
		audioTracks: [],
		textTracks: [],
		videoTracks: [],
		naturalSize: { width: 1920, height: 1080, orientation: "landscape" },
	}) as never;

const tick = (currentTimeSec: number, seekableSec = 600) =>
	({
		currentTime: currentTimeSec,
		seekableDuration: seekableSec,
		playableDuration: seekableSec,
	}) as never;

const adEvent = (event: string, data?: Record<string, unknown>) => ({ event, data }) as never;

const eventsOf = (plugin: FakePlugin) => plugin.on.mock.calls.map(([event]) => event);

const countOf = (plugin: FakePlugin, event: string) =>
	eventsOf(plugin).filter(name => name === event).length;

// Lo que hace useVideoAnalytics al cambiar la lista: registrar y poner al dia.
const registerLate = (bus: Bus, adapter: VideoEventsAdapter, plugin: FakePlugin) => {
	bus.addPlugin(plugin);
	adapter.primeLateRegisteredPlugins([plugin as never]);
};

// Sesion arrancada con el contenido sonando en el segundo 42 de 600.
const startPlayingContent = () => {
	const bus = buildBus();
	const adapter = new VideoEventsAdapter(bus as never);
	const original = buildPluginV2();
	bus.addPlugin(original);

	adapter.onLoadStart({} as never);
	adapter.onLoad(loadData(600));
	adapter.onPlaybackStateChanged({ isPlaying: true } as never);
	adapter.onProgress(tick(42));

	return { bus, adapter, original };
};

describe("plugins que llegan con el video en marcha (PLAYER-580)", () => {
	it("con el contenido sonando reciben la fuente, la duracion, la posicion y onPlay", () => {
		const { bus, adapter, original } = startPlayingContent();
		const callsBefore = original.on.mock.calls.length;
		const busCallsBefore = bus.on.mock.calls.length;

		const tardio = buildPluginV2();
		registerLate(bus, adapter, tardio);

		expect(tardio.on.mock.calls).toEqual([
			["onCreatePlaybackSession", undefined],
			["onSourceChange", undefined],
			["onMetadataLoaded", { metadata: expect.objectContaining({ duration: 600000 }) }],
			["onDurationChange", { duration: 600000, previousDuration: 0 }],
			["onPositionUpdate", { position: 42000, duration: 600000, bufferedPosition: 600000 }],
			[
				"onProgress",
				{ position: 42000, duration: 600000, percentageWatched: expect.closeTo(7) },
			],
			["onPlay", undefined],
		]);
		// Nada por el bus: los que ya estaban no reciben nada nuevo.
		expect(bus.on.mock.calls.length).toBe(busCallsBefore);
		expect(original.on.mock.calls.length).toBe(callsBefore);
	});

	it("en un directo sin duracion anunciada tambien reciben onPlay", () => {
		const bus = buildBus();
		const adapter = new VideoEventsAdapter(bus as never);
		adapter.onLoadStart({} as never);
		adapter.onLoad(loadData(0));
		adapter.onPlaybackStateChanged({ isPlaying: true } as never);
		adapter.onProgress(tick(30, 120));

		const tardio = buildPluginV2();
		registerLate(bus, adapter, tardio);

		expect(eventsOf(tardio)).toEqual([
			"onCreatePlaybackSession",
			"onSourceChange",
			"onMetadataLoaded",
			"onPositionUpdate",
			"onProgress",
			"onPlay",
		]);
	});

	it("con el contenido en pausa no reciben onPlay hasta que se reanuda", () => {
		const { bus, adapter } = startPlayingContent();
		adapter.onPlaybackStateChanged({ isPlaying: false } as never);

		const tardio = buildPluginV2();
		registerLate(bus, adapter, tardio);

		expect(eventsOf(tardio)).toEqual([
			"onCreatePlaybackSession",
			"onSourceChange",
			"onMetadataLoaded",
			"onDurationChange",
			"onPositionUpdate",
			"onProgress",
		]);

		adapter.onPlaybackStateChanged({ isPlaying: true } as never);
		adapter.onProgress(tick(43));
		expect(countOf(tardio, "onPlay")).toBe(1);
	});

	it("durante un anuncio no reciben onPlay hasta el primer tick del contenido", () => {
		const { bus, adapter, original } = startPlayingContent();
		// Android: ExoPlayer reproduce el anuncio, isPlaying no cambia en el corte.
		adapter.onReceiveAdEvent(adEvent("CONTENT_PAUSE_REQUESTED"));
		adapter.onReceiveAdEvent(adEvent("STARTED", { adId: "a1", duration: "15" }));

		const tardio = buildPluginV2();
		registerLate(bus, adapter, tardio);

		expect(eventsOf(tardio)).toEqual([
			"onCreatePlaybackSession",
			"onSourceChange",
			"onMetadataLoaded",
			"onDurationChange",
		]);

		adapter.onProgress(tick(5, 15));
		adapter.onReceiveAdEvent(adEvent("COMPLETED"));
		adapter.onReceiveAdEvent(adEvent("CONTENT_RESUME_REQUESTED"));
		expect(countOf(tardio, "onPlay")).toBe(0);

		const originalPlays = countOf(original, "onPlay");
		adapter.onProgress(tick(42));

		expect(eventsOf(tardio).slice(-3)).toEqual(["onPositionUpdate", "onProgress", "onPlay"]);
		expect(countOf(original, "onPlay")).toBe(originalPlays);

		adapter.onProgress(tick(43));
		expect(countOf(tardio, "onPlay")).toBe(1);
	});

	it("si el contenido vuelve con un onPlay para todos, no reciben otro", () => {
		const { bus, adapter } = startPlayingContent();
		// iOS: IMA pausa el reproductor del contenido durante el corte.
		adapter.onReceiveAdEvent(adEvent("CONTENT_PAUSE_REQUESTED"));
		adapter.onPlaybackStateChanged({ isPlaying: false } as never);
		adapter.onReceiveAdEvent(adEvent("STARTED", { adId: "a1" }));

		const tardio = buildPluginV2();
		registerLate(bus, adapter, tardio);

		adapter.onReceiveAdEvent(adEvent("COMPLETED"));
		adapter.onReceiveAdEvent(adEvent("CONTENT_RESUME_REQUESTED"));
		adapter.onPlaybackStateChanged({ isPlaying: true } as never);
		adapter.onProgress(tick(42));

		expect(countOf(tardio, "onPlay")).toBe(1);
	});

	it("recreados durante el preroll arrancan su sesion y miden al volver el contenido (EITB-1702)", () => {
		const bus = buildBus();
		const adapter = new VideoEventsAdapter(bus as never);
		bus.addPlugin(buildPluginV2());
		adapter.onLoadStart({} as never);
		adapter.onPlaybackStateChanged({ isPlaying: true } as never);
		adapter.onReceiveAdEvent(adEvent("CONTENT_PAUSE_REQUESTED"));
		adapter.onReceiveAdEvent(adEvent("STARTED", { adId: "pre1" }));
		adapter.onReceiveAdEvent(adEvent("COMPLETED"));

		// Entre dos anuncios del pod: el corte sigue abierto.
		const tardio = buildPluginV2();
		registerLate(bus, adapter, tardio);
		expect(eventsOf(tardio)).toEqual(["onCreatePlaybackSession", "onSourceChange"]);

		adapter.onReceiveAdEvent(adEvent("STARTED", { adId: "pre2" }));
		adapter.onReceiveAdEvent(adEvent("COMPLETED"));
		adapter.onReceiveAdEvent(adEvent("CONTENT_RESUME_REQUESTED"));
		adapter.onLoad(loadData(600));
		expect(countOf(tardio, "onPlay")).toBe(0);
		expect(eventsOf(tardio)).toContain("onAdBreakEnd");

		adapter.onProgress(tick(0.5));
		expect(eventsOf(tardio).slice(-1)).toEqual(["onPlay"]);
		expect(countOf(tardio, "onPlay")).toBe(1);
	});

	it("con una fuente nueva no reciben los metadatos, la duracion ni la posicion de la anterior", () => {
		const { bus, adapter } = startPlayingContent();
		adapter.onLoadStart({} as never);

		const tardio = buildPluginV2();
		registerLate(bus, adapter, tardio);

		expect(eventsOf(tardio)).toEqual(["onCreatePlaybackSession", "onSourceChange", "onPlay"]);
	});

	it("un plugin que falla no deja sin poner al dia a los demas", () => {
		const { bus, adapter } = startPlayingContent();
		const roto = buildPluginV2();
		roto.on.mockImplementation(() => {
			throw new Error("roto");
		});
		const sano = buildPluginV2();
		const warn = jest.spyOn(console, "warn").mockImplementation(() => undefined);

		bus.addPlugin(roto);
		bus.addPlugin(sano);
		expect(() =>
			adapter.primeLateRegisteredPlugins([roto as never, sano as never])
		).not.toThrow();

		expect(countOf(sano, "onPlay")).toBe(1);
		warn.mockRestore();
	});
});
