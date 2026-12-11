jest.mock("react-native", () => ({ Platform: { OS: "ios" } }), { virtual: true });
jest.mock("react-native-fs", () => ({ DocumentDirectoryPath: "/docs" }), { virtual: true });
jest.mock(
	"@overon/react-native-overon-player-downloads",
	() => ({
		downloadsManager: { getDownload: () => null },
		DownloadStates: { COMPLETED: "COMPLETED" },
		DownloadType: { BINARY: "BINARY", STREAM: "STREAM" },
	}),
	{ virtual: true }
);
jest.mock("../../../types", () => jest.requireActual("../../../types/enums"));
jest.mock("../../../utils", () => ({
	getBestManifest: (manifests: Array<unknown>) => manifests[0],
	getDRM: () => undefined,
	getManifestSourceType: () => "m3u8",
	getVideoSourceUri: (manifest: { manifestURL: string }) => manifest.manifestURL,
}));
jest.mock("../../../utils/redact", () => ({
	redactJsonForLog: (value: unknown) => JSON.stringify(value),
	redactUrlTokens: (value: string) => value,
}));
jest.mock("../../../core/errors", () => ({
	PlayerError: class PlayerError extends Error {},
}));

import { STREAM_FORMAT_TYPE } from "../../../types/enums";
import { SourceClass } from "../sourceClass";

/**
 * Posición de inicio que el flavour manda al nativo — PLAYER-588.
 *
 * `Video.tsx` convierte `startPosition: undefined` en -1 (sin seek). Con 0, RCTVideo en iOS hace
 * un seek al inicio del item al quedar listo, y en un directo eso es el inicio de la ventana.
 */

const hls = (manifestURL: string, dvrWindowMinutes?: number) => ({
	manifestURL,
	type: STREAM_FORMAT_TYPE.HLS,
	dvr_window_minutes: dvrWindowMinutes,
});

const startPositionOf = (props: {
	isLive: boolean;
	startPosition?: number;
	manifestURL?: string;
	dvrWindowMinutes?: number;
}) => {
	const source = new SourceClass({
		id: 1,
		manifests: [
			hls(props.manifestURL ?? "https://cdn.example.com/live.m3u8", props.dvrWindowMinutes),
		],
		isLive: props.isLive,
		startPosition: props.startPosition,
	});
	return source.playerSource?.startPosition;
};

describe("SourceClass — startPosition (PLAYER-588)", () => {
	beforeAll(() => {
		jest.spyOn(console, "log").mockImplementation(() => undefined);
	});

	it("en un directo con DVR no pide posición de inicio", () => {
		expect(startPositionOf({ isLive: true, dvrWindowMinutes: 5 })).toBeUndefined();
	});

	it("en un directo no pide posición de inicio aunque el flavour pase el currentTime", () => {
		expect(startPositionOf({ isLive: true, startPosition: 282 })).toBeUndefined();
	});

	it("en un directo sin DVR tampoco", () => {
		expect(startPositionOf({ isLive: true })).toBeUndefined();
	});

	it("un falso VOD (directo con start y end) mantiene su posición como hasta ahora", () => {
		const manifestURL = "https://cdn.example.com/live.m3u8?start=1800000000&end=1800003600";
		expect(startPositionOf({ isLive: true, manifestURL })).toBe(0);
	});

	it("un VOD sigue pidiendo la posición en milisegundos", () => {
		expect(startPositionOf({ isLive: false, startPosition: 30 })).toBe(30000);
	});

	it("un VOD sin posición sigue empezando en 0", () => {
		expect(startPositionOf({ isLive: false })).toBe(0);
	});
});

describe("SourceClass — «Ver desde el inicio» y vuelta al directo (PLAYER-588)", () => {
	beforeAll(() => {
		jest.spyOn(console, "log").mockImplementation(() => undefined);
	});

	const dvrSource = () =>
		new SourceClass({
			id: 1,
			manifests: [hls("https://cdn.example.com/live.m3u8?start=1800000000", 120)],
			isLive: true,
		});

	it("«Ver desde el inicio» pide la posición 0: el nativo arranca al inicio del programa", () => {
		const source = dvrSource();

		source.changeDvrUriParameters(1800003600);

		expect(source.playerSource?.uri).toBe("https://cdn.example.com/live.m3u8?start=1800003600");
		expect(source.playerSource?.startPosition).toBe(0);
	});

	it("volver al directo desde el programa no hereda el 0: arranca en el directo", () => {
		const source = dvrSource();
		source.changeDvrUriParameters(1800003600);

		source.reloadDvrStream();

		expect(source.playerSource?.startPosition).toBeUndefined();
	});
});
