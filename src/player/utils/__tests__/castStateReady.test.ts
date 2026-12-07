import { isCastStateReady } from "../castStateReady";

describe("isCastStateReady", () => {
	it("espera mientras useCastState no ha resuelto el estado y el temporizador no ha vencido", () => {
		expect(isCastStateReady(false, undefined)).toBe(false);
	});

	it("espera si el contexto de Cast aún no da estado (null)", () => {
		expect(isCastStateReady(false, null)).toBe(false);
	});

	it("no espera al temporizador si ya se sabe que no hay sesión de Cast", () => {
		expect(isCastStateReady(false, "noDevicesAvailable")).toBe(true);
		expect(isCastStateReady(false, "notConnected")).toBe(true);
	});

	it("no espera al temporizador si ya se sabe que hay sesión de Cast", () => {
		expect(isCastStateReady(false, "connecting")).toBe(true);
		expect(isCastStateReady(false, "connected")).toBe(true);
	});

	it("con el temporizador vencido monta aunque el estado no haya llegado", () => {
		expect(isCastStateReady(true, undefined)).toBe(true);
		expect(isCastStateReady(true, null)).toBe(true);
	});
});
