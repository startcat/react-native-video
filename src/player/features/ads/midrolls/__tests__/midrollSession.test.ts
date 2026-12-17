import { MidrollSession } from "../midrollSession";

// Los cortes reales de Gaupasa 30 en PRE: pre-roll, 20:00, 40:00, 60:00 y post-roll.
const CUES = [0, 1200, 2400, 3600, -1];

function makeSession(over: Partial<{ allowed: boolean; startPosition: number }> = {}) {
	const onMarksChange = jest.fn();
	const session = new MidrollSession({ allowed: true, startPosition: 0, onMarksChange, ...over });
	session.setCuePoints(CUES);
	return { session, onMarksChange };
}

/** El contenido suena de `from` a `to`, con una lectura por segundo como el progreso del fork. */
function play(session: MidrollSession, from: number, to: number, rate = 1) {
	for (let time = from; time <= to; time += rate) {
		session.onContentTime(time, rate);
	}
}

describe("MidrollSession: qué corte suena", () => {
	it("el pre-roll y el post-roll suenan siempre, también en una sesión sin mid-rolls", () => {
		const { session } = makeSession({ allowed: false });
		expect(session.onBreakReady(0, 0)).toBe(true);
		expect(session.onBreakReady(-1, 4777)).toBe(true);
	});

	it("un mid-roll suena cuando la reproducción llega a él, aunque la última lectura sea de hace casi un segundo", () => {
		const { session } = makeSession();
		play(session, 1190, 1199.2);
		expect(session.onBreakReady(1200, 1200.05)).toBe(true);
	});

	it("a velocidad 2x sigue siendo reproducción, no un salto", () => {
		const { session } = makeSession();
		play(session, 1100, 1198, 2);
		session.onContentTime(1201, 2);
		session.onContentTime(1203.4, 2);
		expect(session.getMarks()).toEqual([2400, 3600]);
	});

	it("saltar de 5:00 a 45:00 da solo el de 40:00; el de 20:00 sigue pendiente", () => {
		const { session } = makeSession();
		play(session, 298, 300);
		session.onContentTime(2700, 1);
		expect(session.onBreakReady(2400, 2700)).toBe(true);
		session.onBreakStarted(2400);
		expect(session.getMarks()).toEqual([1200, 3600]);
	});

	it("un corte ofrecido tras un salto que aún no se ha leído se juzga con la posición que trae", () => {
		const { session } = makeSession();
		play(session, 298, 300);
		expect(session.onBreakReady(2400, 2700)).toBe(true);
	});

	it("un corte fuera de turno se descarta y se da por gastado", () => {
		const { session, onMarksChange } = makeSession();
		play(session, 298, 300);
		session.onContentTime(2700, 1);
		session.onBreakReady(2400, 2700);
		session.onBreakStarted(2400);
		// Salto atrás sin que el contenido haya avanzado: mismo trayecto, sin segundo corte.
		expect(session.onBreakReady(1200, 1500)).toBe(false);
		expect(session.getMarks()).toEqual([3600]);
		expect(onMarksChange).toHaveBeenLastCalledWith([3600]);
	});

	it("una sesión sin mid-rolls los descarta todos y no tiene marcas", () => {
		const { session } = makeSession({ allowed: false });
		play(session, 1198, 1199);
		expect(session.onBreakReady(1200, 1200)).toBe(false);
		expect(session.getMarks()).toEqual([]);
	});
});

describe("MidrollSession: Seguir viendo", () => {
	it("al retomar en 35:00 suena el pre-roll y no el corte de 20:00", () => {
		const { session } = makeSession({ startPosition: 2100 });
		expect(session.onBreakReady(0, 2100)).toBe(true);
		expect(session.onBreakReady(1200, 2100)).toBe(false);
		expect(session.getMarks()).toEqual([2400, 3600]);
	});

	it("un corte justo en el punto de inicio, o hasta 1 s después, no suena", () => {
		const { session } = makeSession({ startPosition: 1199 });
		expect(session.onBreakReady(1200, 1200)).toBe(false);
		expect(session.getMarks()).toEqual([2400, 3600]);
	});
});

describe("MidrollSession: marcas de la barra", () => {
	it("sin el 0 ni el -1, ordenadas y sin repetir", () => {
		const { session, onMarksChange } = makeSession();
		session.setCuePoints([3600, 0, 1200, 1200, -1]);
		expect(session.getMarks()).toEqual([1200, 3600]);
		expect(onMarksChange).toHaveBeenLastCalledWith([1200, 3600]);
	});

	it("la marca se va al sonar el corte o al pasar por él, no al saltarlo", () => {
		const { session } = makeSession();
		play(session, 0, 2);
		session.onContentTime(1500, 1);
		expect(session.getMarks()).toEqual([1200, 2400, 3600]);
		play(session, 2398, 2401);
		expect(session.getMarks()).toEqual([1200, 3600]);
	});

	it("no avisa si la lista no cambia", () => {
		const { session, onMarksChange } = makeSession();
		onMarksChange.mockClear();
		play(session, 0, 30);
		expect(onMarksChange).not.toHaveBeenCalled();
	});

	it("si los anuncios fallan no quedan marcas", () => {
		const { session } = makeSession();
		session.onAdsGone();
		expect(session.getMarks()).toEqual([]);
	});
});

describe("MidrollSession: dos saltos antes de que arranque el corte del primero", () => {
	it("iOS: suena el del primero y, al acabar, no se encadena el del segundo", () => {
		const { session } = makeSession();
		play(session, 0, 3);
		session.onContentTime(2700);
		expect(session.onBreakReady(2400, 2700)).toBe(true);
		session.onContentTime(3660);
		session.onBreakStarted(2400);
		expect(session.onBreakReady(3600, 3660)).toBe(false);
	});

	it("Android: un «+10 s» de después no devuelve el corte del segundo", () => {
		const { session } = makeSession();
		play(session, 0, 3);
		expect(session.planSeek(2700)).toBe(2400);
		session.onBreakOffered(2400);
		session.planSeek(3660);
		session.onBreakStarted(2400);
		session.onBreakEnded();
		play(session, 3660, 3720);
		expect(session.planSeek(3730)).toBeNull();
		expect(session.getMarks()).toEqual([1200, 3600]);
	});
});
