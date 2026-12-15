import { readFileSync } from "fs";
import { resolve } from "path";

// El botón se pinta en dos sitios: con los controles a la vista y sin ellos. Los dos tienen que
// decir si la app pasa `onNext`, o «Saltar créditos» haría cosas distintas en cada uno.
const OVERLAY = resolve(__dirname, "../../..");

describe("TimeMarks sabe si la app pasa onNext (PLAYER-604)", () => {
	it.each(["wrapper.tsx", "controls/wrapper.tsx"])("%s", file => {
		const source = readFileSync(resolve(OVERLAY, file), "utf8");
		const mounts = source.match(/<TimeMarks[\s\S]*?\/>/g) ?? [];

		expect(mounts).toHaveLength(1);
		expect(mounts[0]).toMatch(/canGoNext=\{!!\w+\.events\?\.onNext\}/);
	});

	it("si no se dice, se queda como siempre (NEXT)", () => {
		const source = readFileSync(resolve(__dirname, "../wrapper.tsx"), "utf8");
		expect(source).toContain("canGoNext = true");
	});
});
