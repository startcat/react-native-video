import { toAdTimeoutMs, toCastAdTagUrl } from "../ads";

describe("toAdTimeoutMs (PLAYER-584)", () => {
	it("pasa los ms tal cual si son un entero positivo", () => {
		expect(toAdTimeoutMs(5000)).toBe(5000);
	});

	it("redondea a ms enteros, con 1 ms como mínimo", () => {
		expect(toAdTimeoutMs(4999.6)).toBe(5000);
		expect(toAdTimeoutMs(0.2)).toBe(1);
	});

	it.each([undefined, null, 0, -5000, Number.NaN, Number.POSITIVE_INFINITY])(
		"con %p no fija nada y el nativo usa el tiempo de IMA",
		value => {
			expect(toAdTimeoutMs(value)).toBeUndefined();
		}
	);

	it("ignora valores que no son números", () => {
		expect(toAdTimeoutMs("5000" as unknown as number)).toBeUndefined();
	});
});

describe("toCastAdTagUrl (PLAYER-584)", () => {
	it("pasa las URLs tal cual", () => {
		const url = "https://pubads.g.doubleclick.net/gampad/ads?iu=/1/x&output=vmap&correlator=";
		expect(toCastAdTagUrl(url)).toBe(url);
	});

	it.each([
		"data:application/xml;base64,PHZtYXA+",
		"data:application/xml,%3Cvmap%3E",
		"DATA:application/xml,%3Cvmap%3E",
	])("no manda a Cast un VAST/VMAP en línea (%s)", uri => {
		expect(toCastAdTagUrl(uri)).toBeUndefined();
	});

	it.each([undefined, null, ""])("sin tag (%p) no manda nada", value => {
		expect(toCastAdTagUrl(value)).toBeUndefined();
	});
});
