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
type Registrable = { on?: unknown; destroy: () => void };

const buildBus = () => {
	let plugins: Registrable[] = [];
	return {
		addPlugin: (plugin: Registrable) => plugins.push(plugin),
		on: jest.fn((event: string, payload: unknown) =>
			plugins.forEach(plugin => {
				if (typeof plugin.on === "function") {
					plugin.on(event, payload);
				}
			})
		),
		destroy: () => {
			plugins.forEach(plugin => plugin.destroy());
			plugins = [];
		},
	};
};

type Bus = ReturnType<typeof buildBus>;

// Como toLegacyPlugin de los paquetes de Youbora y Comscore: metodos con nombre
// que llaman al on() del plugin envuelto, y sin on() propio.
const toLegacyPlugin = (v2: FakePlugin) => ({
	name: v2.name,
	version: v2.version,
	destroy: () => v2.destroy(),
	onCreatePlaybackSession: () => v2.on("onCreatePlaybackSession", undefined),
	onSourceChange: () => v2.on("onSourceChange", undefined),
	onMetadataLoaded: (p: unknown) => v2.on("onMetadataLoaded", p),
	onDurationChange: (p: unknown) => v2.on("onDurationChange", p),
	onPositionUpdate: (p: unknown) => v2.on("onPositionUpdate", p),
	onProgress: (p: unknown) => v2.on("onProgress", p),
	onPlay: () => v2.on("onPlay", undefined),
	onBufferStart: () => v2.on("onBufferStart", undefined),
	onAdBreakBegin: (p: unknown) => v2.on("onAdBreakBegin", p),
	onAdBegin: (p: unknown) => v2.on("onAdBegin", p),
});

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

const busCount = (bus: Bus, event: string) =>
	bus.on.mock.calls.filter(([name]) => name === event).length;

// Lo que hace useVideoAnalytics al cambiar la lista: destruir los que habia,
// registrar los nuevos y ponerlos al dia.
const registerLate = (bus: Bus, adapter: VideoEventsAdapter, ...plugins: Registrable[]) => {
	bus.destroy();
	plugins.forEach(bus.addPlugin);
	adapter.primeLateRegisteredPlugins(plugins as never);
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

// Corte de midroll abierto en el segundo 42. En la A15 sale un tick con la
// posicion y la duracion del anuncio antes de STARTED (PLAYER-538).
const openMidroll = (adapter: VideoEventsAdapter) => {
	adapter.onReceiveAdEvent(adEvent("CONTENT_PAUSE_REQUESTED"));
	adapter.onProgress(tick(0.3, 15));
	adapter.onReceiveAdEvent(adEvent("STARTED", { adId: "a1", duration: "15" }));
};

describe("plugins que llegan con el video en marcha (PLAYER-580)", () => {
	it("con el contenido sonando reciben la fuente, la duracion, la posicion y onPlay", () => {
		const { bus, adapter, original } = startPlayingContent();
		const busCallsBefore = bus.on.mock.calls.length;
		const originalCallsBefore = original.on.mock.calls.length;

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
		// Nada por el bus: ponerse al dia no repite eventos a nadie mas.
		expect(bus.on.mock.calls.length).toBe(busCallsBefore);
		expect(original.destroy).toHaveBeenCalledTimes(1);
		expect(original.on.mock.calls.length).toBe(originalCallsBefore);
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

	it("con el contenido rebufferizando reciben onBufferStart despues de onPlay", () => {
		const { bus, adapter } = startPlayingContent();
		// iOS: isPlaying no baja durante el rebuffer.
		adapter.onBuffer({ isBuffering: true } as never);

		const tardio = buildPluginV2();
		registerLate(bus, adapter, tardio);

		expect(eventsOf(tardio).slice(-2)).toEqual(["onPlay", "onBufferStart"]);

		adapter.onBuffer({ isBuffering: false } as never);
		expect(eventsOf(tardio).slice(-1)).toEqual(["onBufferStop"]);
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

	it("durante un anuncio reciben su corte y su anuncio, y onPlay con el primer tick del contenido", () => {
		const { bus, adapter } = startPlayingContent();
		// Android: ExoPlayer reproduce el anuncio, isPlaying no cambia en el corte.
		openMidroll(adapter);

		const tardio = buildPluginV2();
		registerLate(bus, adapter, tardio);

		expect(tardio.on.mock.calls.slice(4)).toEqual([
			["onAdBreakBegin", expect.objectContaining({ adBreakId: expect.any(String) })],
			["onAdBegin", expect.objectContaining({ adId: "a1", adDuration: 15000 })],
		]);
		expect(eventsOf(tardio)).not.toContain("onPlay");

		adapter.onProgress(tick(5, 15));
		adapter.onReceiveAdEvent(adEvent("COMPLETED"));
		adapter.onReceiveAdEvent(adEvent("CONTENT_RESUME_REQUESTED"));
		expect(countOf(tardio, "onPlay")).toBe(0);
		expect(eventsOf(tardio).slice(-3)).toEqual(["onAdEnd", "onAdBreakEnd", "onContentResume"]);

		const busPlays = busCount(bus, "onPlay");
		adapter.onProgress(tick(42));

		expect(eventsOf(tardio).slice(-3)).toEqual(["onPositionUpdate", "onProgress", "onPlay"]);
		// Ese onPlay es solo suyo: no sale por el bus.
		expect(busCount(bus, "onPlay")).toBe(busPlays);

		adapter.onProgress(tick(43));
		expect(countOf(tardio, "onPlay")).toBe(1);
	});

	it("tras el corte no reciben como contenido el tick del anuncio previo a STARTED", () => {
		const { bus, adapter } = startPlayingContent();
		openMidroll(adapter);
		adapter.onReceiveAdEvent(adEvent("COMPLETED"));
		adapter.onReceiveAdEvent(adEvent("CONTENT_RESUME_REQUESTED"));

		// Llega antes del primer tick del contenido.
		const tardio = buildPluginV2();
		registerLate(bus, adapter, tardio);

		expect(tardio.on).toHaveBeenCalledWith("onPositionUpdate", {
			position: 42000,
			duration: 600000,
			bufferedPosition: 600000,
		});
		expect(eventsOf(tardio).slice(-1)).toEqual(["onPlay"]);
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

		// Entre dos anuncios del pod: el corte sigue abierto, no suena ninguno.
		const tardio = buildPluginV2();
		registerLate(bus, adapter, tardio);
		expect(eventsOf(tardio)).toEqual([
			"onCreatePlaybackSession",
			"onSourceChange",
			"onAdBreakBegin",
		]);

		adapter.onReceiveAdEvent(adEvent("STARTED", { adId: "pre2" }));
		adapter.onReceiveAdEvent(adEvent("COMPLETED"));
		adapter.onReceiveAdEvent(adEvent("CONTENT_RESUME_REQUESTED"));
		adapter.onLoad(loadData(600));
		expect(countOf(tardio, "onPlay")).toBe(0);

		adapter.onProgress(tick(0.5));
		expect(eventsOf(tardio).slice(-1)).toEqual(["onPlay"]);
		expect(countOf(tardio, "onPlay")).toBe(1);
	});

	it("en el preroll de iOS, con el tick antes del play, reciben un solo onPlay", () => {
		const bus = buildBus();
		const adapter = new VideoEventsAdapter(bus as never);
		bus.addPlugin(buildPluginV2());
		adapter.onLoadStart({} as never);
		adapter.onReceiveAdEvent(adEvent("CONTENT_PAUSE_REQUESTED"));
		adapter.onReceiveAdEvent(adEvent("STARTED", { adId: "pre1" }));

		const tardio = buildPluginV2();
		registerLate(bus, adapter, tardio);

		adapter.onReceiveAdEvent(adEvent("COMPLETED"));
		adapter.onReceiveAdEvent(adEvent("CONTENT_RESUME_REQUESTED"));
		adapter.onLoad(loadData(600));
		// El contenido manda su primer tick antes de pasar a reproduciendo.
		adapter.onProgress(tick(0.1));
		expect(countOf(tardio, "onPlay")).toBe(0);

		adapter.onPlaybackStateChanged({ isPlaying: true } as never);
		adapter.onProgress(tick(0.4));

		expect(countOf(tardio, "onPlay")).toBe(1);
		expect(eventsOf(tardio).lastIndexOf("onPlay")).toBeGreaterThan(
			eventsOf(tardio).indexOf("onProgress")
		);
	});

	it("los pendientes de un anuncio no pasan a la fuente nueva", () => {
		const { bus, adapter } = startPlayingContent();
		openMidroll(adapter);

		const tardio = buildPluginV2();
		registerLate(bus, adapter, tardio);

		// Cambio de fuente en mitad del corte; el corte se cierra despues.
		adapter.onLoadStart({} as never);
		adapter.onReceiveAdEvent(adEvent("ALL_ADS_COMPLETED"));
		adapter.onProgress(tick(1));

		expect(countOf(tardio, "onPlay")).toBe(0);
	});

	it("con una fuente nueva no reciben los metadatos, la duracion ni la posicion de la anterior", () => {
		const { bus, adapter } = startPlayingContent();
		adapter.onLoadStart({} as never);

		const tardio = buildPluginV2();
		registerLate(bus, adapter, tardio);

		expect(eventsOf(tardio)).toEqual(["onCreatePlaybackSession", "onSourceChange", "onPlay"]);
	});

	it("un plugin envuelto con toLegacyPlugin no recibe nada, como antes", () => {
		const { bus, adapter } = startPlayingContent();
		const envuelto = buildPluginV2();

		registerLate(bus, adapter, toLegacyPlugin(envuelto));

		expect(envuelto.on).not.toHaveBeenCalled();
	});

	it("un plugin que falla no deja sin poner al dia a los demas", () => {
		const { bus, adapter } = startPlayingContent();
		const roto = buildPluginV2();
		roto.on.mockImplementation(() => {
			throw new Error("roto");
		});
		const sano = buildPluginV2();
		const warn = jest.spyOn(console, "warn").mockImplementation(() => undefined);

		expect(() => registerLate(bus, adapter, roto, sano)).not.toThrow();

		expect(countOf(sano, "onPlay")).toBe(1);
		warn.mockRestore();
	});
});
