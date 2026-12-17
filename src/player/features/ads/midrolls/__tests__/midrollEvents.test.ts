import { parseCuePoints } from "../midrollEvents";

describe("parseCuePoints", () => {
	it("iOS manda la lista y Android, una cadena", () => {
		expect(parseCuePoints([0, 1200, -1])).toEqual([0, 1200, -1]);
		expect(parseCuePoints("0.0,1200.0,1569.5,-1.0")).toEqual([0, 1200, 1569.5, -1]);
	});

	it("sin cortes o con valores raros, lo que se pueda leer", () => {
		expect(parseCuePoints("")).toEqual([]);
		expect(parseCuePoints(undefined)).toEqual([]);
		expect(parseCuePoints("60,x,120")).toEqual([60, 120]);
	});
});
