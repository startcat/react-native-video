import { readFileSync } from "fs";
import { resolve } from "path";
import { styles } from "../../../../flavours/styles";

// IMA cuenta como obstrucción cualquier vista encima del anuncio, aunque sea transparente, y baja la visibilidad que
// miden los anunciantes. El rótulo de la app tapa lo suyo; su contenedor no puede tapar nada.
const NORMAL = resolve(__dirname, "../../../../flavours/normal/index.tsx");

jest.mock("react-native", () => ({
	StyleSheet: { create: (styles: unknown) => styles, absoluteFillObject: {} },
}));

describe("El contenedor de components.adOverlay no tapa el anuncio", () => {
	it("no tiene alto", () => {
		expect(styles.adOverlay).toMatchObject({ position: "absolute", top: 0, height: 0 });
		expect(styles.adOverlay).not.toHaveProperty("bottom");
	});

	it("es el que se usa", () => {
		const source = readFileSync(NORMAL, "utf8");
		expect(source).toMatch(
			/<View style=\{styles\.adOverlay\} pointerEvents="none">\s*<AdOverlay /
		);
	});
});
