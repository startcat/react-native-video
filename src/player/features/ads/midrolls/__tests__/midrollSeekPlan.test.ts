import { MidrollSession } from "../midrollSession";

const CUES = [0, 60, 120, 180, 240, 300, -1];

function session({ allowed = true, startPosition = 0, at = 5 } = {}) {
	const onMarksChange = jest.fn();
	const s = new MidrollSession({ allowed, startPosition, onMarksChange });
	s.setCuePoints(CUES);
	s.onContentTime(at - 1, 1, 0);
	s.onContentTime(at, 1, 0);
	return s;
}

describe("MidrollSession.planSeek: el corte que suena con un salto (Android)", () => {
	it("al avanzar, el último de los saltados", () => {
		expect(session().planSeek(210, 0)).toBe(180);
	});

	it("sin cortes por medio, ninguno", () => {
		expect(session().planSeek(50, 0)).toBeNull();
	});

	it("dos saltos seguidos: manda el segundo", () => {
		const s = session();
		expect(s.planSeek(130, 0)).toBe(120);
		expect(s.planSeek(290, 300)).toBe(240);
	});

	it("«+10 s» dos veces con el corte en el primero: sigue sonando ese", () => {
		const s = session({ at: 115 });
		expect(s.planSeek(125, 0)).toBe(120);
		expect(s.planSeek(135, 300)).toBe(120);
	});

	it("si ese corte ya sonó, el siguiente salto corto no da otro", () => {
		const s = session({ at: 115 });
		s.planSeek(125, 0);
		s.onBreakStarted(120);
		expect(s.planSeek(135, 300)).toBeNull();
	});

	it("justo después de un corte, el trayecto ya ha tenido el suyo", () => {
		const s = session();
		s.planSeek(290, 0);
		s.onBreakStarted(240);
		expect(s.planSeek(350, 300)).toBeNull();
	});

	it("al retroceder con otro pendiente a 60 s o menos por delante, ninguno", () => {
		const s = session();
		s.planSeek(290, 0);
		s.onBreakStarted(240);
		s.onContentTime(290, 1, 20_000);
		s.onContentTime(291, 1, 21_000);
		expect(s.planSeek(70, 21_000)).toBeNull(); // 120 queda a 50 s
		expect(s.getMarks()).toEqual([60, 120, 180, 300]);
	});

	it("al retroceder sin otro a 60 s o menos por delante, suena el de detrás", () => {
		const s = session();
		s.planSeek(350, 0);
		s.onBreakStarted(300);
		s.onContentTime(350, 1, 20_000);
		s.onContentTime(351, 1, 21_000);
		expect(s.planSeek(330, 21_000)).toBe(240);
	});

	it("un corte en el punto de inicio o antes no suena nunca", () => {
		const s = session({ startPosition: 130, at: 131 });
		expect(s.planSeek(125, 0)).toBeNull();
		expect(s.planSeek(200, 300)).toBe(180);
	});

	it("antes de la primera lectura, cuenta desde el punto de inicio", () => {
		const s = new MidrollSession({ allowed: true, startPosition: 130 });
		s.setCuePoints(CUES);
		expect(s.planSeek(250, 0)).toBe(240);
	});

	it("sin mid-rolls permitidos, ninguno", () => {
		expect(session({ allowed: false }).planSeek(290, 0)).toBeNull();
	});
});

describe("MidrollSession: lecturas de posición alrededor del salto", () => {
	it("una lectura anterior al salto que llega tarde no cuenta como retroceso", () => {
		const s = session();
		expect(s.planSeek(130, 0)).toBe(120);
		s.onContentTime(6, 1, 100);
		expect(s.planSeek(290, 300)).toBe(240);
		expect(s.getMarks()).toEqual([60, 120, 180, 240, 300]);
	});

	it("la lectura del destino cierra la espera y la reproducción sigue contando", () => {
		const s = session();
		s.planSeek(118, 0);
		s.onContentTime(118, 1, 200);
		s.onContentTime(119, 1, 1_200);
		s.onContentTime(120.2, 1, 2_400);
		expect(s.getMarks()).toEqual([60, 180, 240, 300]);
	});

	it("si el reproductor no llega al destino, a los 3 s vale lo que diga", () => {
		const s = session();
		s.planSeek(290, 0);
		s.onContentTime(59, 1, 3_001);
		s.onContentTime(60.1, 1, 5_000);
		expect(s.getMarks()).toEqual([120, 180, 240, 300]);
	});
});

describe("MidrollSession: cortes que no llegan a sonar", () => {
	it("aceptado y terminado sin anuncio: se gasta y se quita su marca", () => {
		const s = session();
		s.planSeek(130, 0);
		s.onBreakOffered(120);
		s.onBreakEnded();
		expect(s.getMarks()).toEqual([60, 180, 240, 300]);
	});

	it("un corte que suena y acaba no gasta ningún otro", () => {
		const s = session();
		s.planSeek(130, 0);
		s.onBreakOffered(120);
		s.onBreakStarted(120);
		s.onBreakEnded();
		s.onBreakEnded();
		expect(s.getMarks()).toEqual([60, 180, 240, 300]);
	});

	it("descartado por el nativo: se quita su marca", () => {
		const s = session();
		s.onBreakDropped(180);
		expect(s.getMarks()).toEqual([60, 120, 240, 300]);
	});

	it("sabe si queda post-roll", () => {
		const s = session();
		expect(s.hasPostroll()).toBe(true);
		s.onAdsGone();
		expect(s.hasPostroll()).toBe(false);
	});
});
