/*
 * PLAYER-585: destroy cancela el AD_BREAK_FETCH_ERROR que esperaba su LOG, para que no
 * salga un onAdError cuando el reproductor ya se ha ido.
 */
import { VideoEventsAdapter } from "../VideoEventsAdapter";

jest.mock(
	"@overon/react-native-overon-player-analytics-plugins",
	() => ({
		PlayerAnalyticsEvents: jest.fn(),
		createHandlerError: (code: string) => new Error(code),
	}),
	{ virtual: true }
);

describe("VideoEventsAdapter.destroy (PLAYER-585)", () => {
	beforeEach(() => {
		jest.useFakeTimers();
		jest.spyOn(console, "log").mockImplementation(() => undefined);
	});

	afterEach(() => {
		jest.useRealTimers();
		jest.restoreAllMocks();
	});

	it("cancela el AD_BREAK_FETCH_ERROR pendiente", () => {
		const analyticsEvents = { on: jest.fn(), destroy: jest.fn() };
		const adapter = new VideoEventsAdapter(analyticsEvents as never);
		adapter.onReceiveAdEvent({ event: "AD_BREAK_FETCH_ERROR", data: {} } as never);

		adapter.destroy();
		jest.advanceTimersByTime(2000);

		expect(analyticsEvents.on.mock.calls.filter(c => c[0] === "onAdError")).toHaveLength(0);
	});

	it("sin destroy, sale al cerrar la ventana", () => {
		const analyticsEvents = { on: jest.fn(), destroy: jest.fn() };
		const adapter = new VideoEventsAdapter(analyticsEvents as never);
		adapter.onReceiveAdEvent({ event: "AD_BREAK_FETCH_ERROR", data: {} } as never);

		jest.advanceTimersByTime(2000);

		expect(analyticsEvents.on.mock.calls.filter(c => c[0] === "onAdError")).toHaveLength(1);
	});
});
