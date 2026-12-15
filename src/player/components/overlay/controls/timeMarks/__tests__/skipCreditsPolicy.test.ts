import { CONTROL_ACTION } from "../../../../../types/enums";
import { skipCreditsAction } from "../skipCreditsPolicy";

describe("skipCreditsAction (PLAYER-604)", () => {
	it("con onNext en la app, al siguiente vídeo, como hasta ahora", () => {
		expect(skipCreditsAction({ end: 1445 }, 1448, true)).toEqual({ id: CONTROL_ACTION.NEXT });
	});

	it("sin onNext, al final de los créditos", () => {
		expect(skipCreditsAction({ end: 1445 }, 1448, false)).toEqual({
			id: CONTROL_ACTION.SEEK,
			value: 1445,
		});
	});

	it("sin onNext ni final en la marca, al final del vídeo", () => {
		expect(skipCreditsAction({}, 1448, false)).toEqual({
			id: CONTROL_ACTION.SEEK,
			value: 1448,
		});
	});

	it("sin saber a dónde saltar, no inventa una posición", () => {
		expect(skipCreditsAction({}, undefined, false)).toEqual({ id: CONTROL_ACTION.NEXT });
	});
});
