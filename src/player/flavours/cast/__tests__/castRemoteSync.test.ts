import { decideCastRemoteSync } from "../castRemoteSync";

/**
 * PLAYER-599: con la tele reproduciendo A, el player abre B y manda su LOAD.
 * La tele sigue un momento informando de A (a veces su primer estado llega
 * después del LOAD): eso no es un cambio desde otro dispositivo. Cuando informa
 * de B, mandan los metadatos de las props.
 */
describe("castRemoteSync — decideCastRemoteSync (PLAYER-599)", () => {
	const A = "https://api.example.com/v1/catalog/a";
	const B = "https://api.example.com/v1/catalog/b";
	const C = "https://api.example.com/v1/catalog/c";

	it("la tele aún con A tras el LOAD de B: no es un cambio remoto", () => {
		expect(
			decideCastRemoteSync({
				castUrl: A,
				localLoadedUrl: B,
				ownLoadUrl: B,
				awaitingOwnLoad: true,
			})
		).toBe("ignore");
	});

	it("la tele ya con B: es nuestro contenido", () => {
		expect(
			decideCastRemoteSync({
				castUrl: B,
				localLoadedUrl: B,
				ownLoadUrl: B,
				awaitingOwnLoad: true,
			})
		).toBe("own-content");
	});

	it("nuestro contenido aunque antes se diera por bueno otro (vuelve a las props)", () => {
		expect(decideCastRemoteSync({ castUrl: B, localLoadedUrl: A, ownLoadUrl: B })).toBe(
			"own-content"
		);
	});

	it("con nuestro contenido ya en la tele, otro dispositivo pone C: cambio remoto, como antes", () => {
		expect(
			decideCastRemoteSync({
				castUrl: C,
				localLoadedUrl: B,
				ownLoadUrl: B,
				awaitingOwnLoad: false,
			})
		).toBe("remote-change");
	});

	it("sin LOAD propio todavía, nada", () => {
		expect(decideCastRemoteSync({ castUrl: A, localLoadedUrl: null, ownLoadUrl: null })).toBe(
			"ignore"
		);
	});

	it("sin URL en la tele, nada", () => {
		expect(decideCastRemoteSync({ castUrl: undefined, localLoadedUrl: B, ownLoadUrl: B })).toBe(
			"ignore"
		);
	});

	it("sin LOAD propio pero con un cambio remoto ya visto, sigue detectando el siguiente", () => {
		expect(decideCastRemoteSync({ castUrl: C, localLoadedUrl: A, ownLoadUrl: null })).toBe(
			"remote-change"
		);
	});
});
