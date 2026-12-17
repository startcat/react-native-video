/**
 * Puerto de `tests/ima-midroll-tracker.spec.ts` de la web de EITB (EITB-1940): mismos casos y mismas
 * caminatas aleatorias, para que las dos plataformas cumplan las mismas reglas (EITB-2119).
 */
import { MidrollTracker } from "../midrollTracker";

const MINUTE = 60;

// Gaupasa 34, measured in Chrome on 10/11/2026: cues in content seconds, with the preroll and the postroll.
const GAUPASA_CUES = [0, 205, 854, 1383, 2236, 3000, -1];

// The GAM rule measured on PRE on 24/11/2026 (Gaupasa 33): a mid-roll every 10 minutes.
const GAM_CUES = [0, 600, 1200, 1800, 2400, -1];

// A seek back landing this close before a pending cue waits for it (the tracker's NEAR_CUE_SECONDS).
const NEAR_CUE = 60;

// Each seed replays the same session, so a failing walk names the seed to rerun.
const WALK_SEEDS = Array.from({ length: 400 }, (_, index) => index + 1);

const WALK_STEPS = 60;

// Mid-roll times a walk draws from: two right after the start, the rest across the content.
const MIDROLL_CHOICES = [0.5, 1, 5, 10, 20, 30, 45, 60, 90, 120, 150, 200, 240, 300];

const CONTENT_END = 320;

const LOOKAHEAD = 0.5;

function makeTracker(
	cuePoints: number[] = GAUPASA_CUES,
	isPlayable: (cue: number) => boolean = () => true
) {
	const onCuesPassed = jest.fn();
	const tracker = new MidrollTracker({ getCuePoints: () => cuePoints, isPlayable, onCuesPassed });
	const due = () => cuePoints.filter(cue => cue > 0 && tracker.isDue(cue));
	const passed = () => cuePoints.filter(cue => cue > 0 && tracker.isPassed(cue));
	return { tracker, onCuesPassed, due, passed };
}

/** IMA polling the playhead while the content plays from `from` to `to`. */
function playThrough(tracker: MidrollTracker, from: number, to: number) {
	for (let time = from; time <= to; time += 0.25) {
		tracker.playhead(time);
	}
}

/** Park-Miller generator, with no bitwise maths: a seed always draws the same numbers. */
function seededRandom(seed: number) {
	let state = seed % 2147483647 || 1;
	return () => {
		state = (state * 48271) % 2147483647;
		return (state - 1) / 2147483646;
	};
}

/** The walks read on a 0.25 s grid, so reads land exactly on the cues. */
function onQuarter(seconds: number) {
	return Math.round(seconds * 4) / 4;
}

type StepKind =
	| "start"
	| "playback"
	| "read in place"
	| "seek forward"
	| "seek back"
	| "break played"
	| "break dropped";

/** What the model says the tracker holds, kept apart from it: cues due, played, fired by IMA (crossed or dropped), and the trip. */
type Model = {
	lastRead: number | null;
	due: Set<number>;
	played: Set<number>;
	fired: Set<number>;
	tripPlayed: boolean;
};

type WalkStep = {
	where: string;
	kind: StepKind;
	/** The content time read, or the cue of the break. */
	time: number;
	returned: number;
	midrolls: number[];
	isPlayable(cue: number): boolean;
	before: Model;
	after: Model;
	/** What the tracker reports after the step. */
	dueAfter: number[];
	passedAfter: number[];
	aheadAfter: number[];
	cuesPassedCalls: number;
};

const isRead = (step: WalkStep) => step.kind !== "break played" && step.kind !== "break dropped";

const sorted = (cues: Iterable<number>) => [...cues].sort((a, b) => a - b);

/** The rules of docs/plans/040 (P4) applied to the model, step by step. */
function nextModel(
	model: Model,
	kind: StepKind,
	time: number,
	midrolls: number[],
	isPlayable: (cue: number) => boolean
): Model {
	const next: Model = {
		...model,
		due: new Set(model.due),
		played: new Set(model.played),
		fired: new Set(model.fired),
	};
	if (kind === "break played") {
		next.due.delete(time);
		next.played.add(time);
		next.tripPlayed = true;
		return next;
	}
	if (kind === "break dropped") {
		next.due.delete(time);
		next.fired.add(time);
		return next;
	}
	const previous = model.lastRead;
	next.lastRead = time;
	if (previous === null) {
		return next;
	}
	if (time < previous) {
		// The cue IMA goes for, the latest pending behind the landing, unless the trip played or one is pending a minute ahead.
		const isPending = (cue: number) => !next.played.has(cue) && !next.fired.has(cue);
		const behind = midrolls.filter(cue => cue <= time && isPending(cue));
		const hasNearCue = midrolls.some(
			cue => cue > time && cue - time <= NEAR_CUE && isPending(cue) && isPlayable(cue)
		);
		const target = behind.length ? Math.max(...behind) : null;
		next.due = new Set(
			target !== null && !model.tripPlayed && !hasNearCue && isPlayable(target)
				? [target]
				: []
		);
		return next;
	}
	if (time - previous <= 2) {
		if (time > previous) {
			next.tripPlayed = false;
		}
		midrolls
			.filter(cue => cue > previous && cue <= time + LOOKAHEAD && !next.played.has(cue))
			.forEach(cue => next.due.add(cue));
		midrolls.filter(cue => cue > previous && cue <= time).forEach(cue => next.fired.add(cue));
		return next;
	}
	const pending = (cue: number) => !next.played.has(cue) && !next.fired.has(cue);
	const skipped = model.tripPlayed
		? []
		: midrolls.filter(cue => cue > previous && cue <= time && pending(cue) && isPlayable(cue));
	next.due = new Set(skipped.length ? [Math.max(...skipped)] : []);
	return next;
}

/** A seeded session: IMA polls while the viewer plays, pauses and seeks both ways, and some due breaks play. */
function walk(seed: number, check: (step: WalkStep) => string | undefined): string[] {
	const random = seededRandom(seed);
	const chance = (probability: number) => random() < probability;
	const pick = <T>(choices: readonly T[]) => choices[Math.floor(random() * choices.length)] as T;
	const midrolls = MIDROLL_CHOICES.filter(() => chance(0.35));
	const playable = new Set(midrolls.filter(() => chance(0.75)));
	const isPlayable = (cue: number) => playable.has(cue);
	let cuesPassedCalls = 0;
	const tracker = new MidrollTracker({
		getCuePoints: () => [0, ...midrolls, -1],
		isPlayable,
		onCuesPassed: () => {
			cuesPassedCalls += 1;
		},
	});
	let model: Model = {
		lastRead: null,
		due: new Set(),
		played: new Set(),
		fired: new Set(),
		tripPlayed: false,
	};
	let position = chance(0.5) ? 0 : onQuarter(random() * 200);
	const violations: string[] = [];
	const step = (kind: StepKind, time: number, index: number) => {
		cuesPassedCalls = 0;
		let returned = time;
		if (kind === "break played") {
			tracker.markPlayed(time);
		} else if (kind === "break dropped") {
			tracker.markDropped(time);
		} else {
			returned = tracker.playhead(time);
		}
		const after = nextModel(model, kind, time, midrolls, isPlayable);
		const observed: WalkStep = {
			where: `seed ${seed}, step ${index}`,
			kind,
			time,
			returned,
			midrolls,
			isPlayable,
			before: model,
			after,
			dueAfter: midrolls.filter(cue => tracker.isDue(cue)),
			passedAfter: midrolls.filter(cue => tracker.isPassed(cue)),
			aheadAfter: midrolls.filter(cue => tracker.isAhead(cue)),
			cuesPassedCalls,
		};
		model = after;
		if (isRead(observed)) {
			position = time;
		}
		const violation = check(observed);
		if (violation) {
			violations.push(`${observed.where} (${kind} ${time}): ${violation}`);
		}
	};
	const dueCues = () => midrolls.filter(cue => model.due.has(cue));
	const outOfTurnCues = () =>
		midrolls.filter(cue => !model.due.has(cue) && !model.played.has(cue));
	const cuesAhead = () => midrolls.filter(cue => cue > position);
	step("start", position, 0);
	for (let index = 1; index <= WALK_STEPS; index += 1) {
		const roll = random();
		const dueNow = dueCues();
		const notDue = outOfTurnCues();
		if (dueNow.length && roll < 0.2) {
			step("break played", pick(dueNow), index);
		} else if (notDue.length && roll < 0.24) {
			step("break dropped", pick(notDue), index); // IMA goes for a cue out of turn, and the provider drops it
		} else if (position >= 0.5 && (position > CONTENT_END || roll < 0.33)) {
			step("seek back", onQuarter(random() * (position - 0.25)), index);
		} else if (roll < 0.38) {
			step("read in place", position, index); // the content paused, or IMA polling the landing
		} else if (roll < 0.72) {
			step("playback", position + pick([0.25, 0.5, 1, 1.75, 2]), index);
		} else {
			const ahead = cuesAhead();
			const target =
				ahead.length && chance(0.6)
					? pick(ahead) + pick([0, 0.25, 1, 5])
					: position + onQuarter(2.25 + random() * 150);
			step("seek forward", Math.max(target, position + 2.25), index);
		}
	}
	return violations;
}

function violationsOf(check: (step: WalkStep) => string | undefined) {
	return WALK_SEEDS.flatMap(seed => walk(seed, check)).slice(0, 3);
}

/**
 * tests
 */

describe("MidrollTracker: what IMA reads", () => {
	it("hands IMA the real content time in playback and on seeks both ways", () => {
		const { tracker } = makeTracker();

		expect(tracker.playhead(4)).toBe(4);
		expect(tracker.playhead(4.25)).toBe(4.25);
		expect(tracker.playhead(1796)).toBe(1796);
		expect(tracker.playhead(840)).toBe(840);
	});
});

describe("MidrollTracker: which breaks may play", () => {
	it("before IMA's first read, lets any break through: nothing to judge by yet", () => {
		const { tracker } = makeTracker();

		expect(tracker.isDue(854)).toBe(true);
	});

	it("playback reaching a cue makes it due, a little before the read that reaches it", () => {
		const { tracker, due } = makeTracker();
		playThrough(tracker, 200, 204.5);

		expect(due()).toEqual([205]);
	});

	it("use case: a seek over 03:25, 14:14 and 23:03 leaves only 23:03 due; the other two stay pending", () => {
		const { tracker, due, passed } = makeTracker();
		tracker.playhead(4);

		tracker.playhead(1796);

		expect(due()).toEqual([1383]);
		expect(passed()).toEqual([]); // pending: their marks stay
	});

	it("of the cues a seek skips, the latest the session can play is the one due", () => {
		const { tracker, due } = makeTracker(GAUPASA_CUES, cue => cue !== 1383);
		tracker.playhead(4);

		tracker.playhead(1796);

		expect(due()).toEqual([854]);
	});

	it("a seek that skips no playable cue leaves nothing due", () => {
		const { tracker, due } = makeTracker(GAUPASA_CUES, () => false);
		tracker.playhead(4);

		tracker.playhead(1796);

		expect(due()).toEqual([]);
	});

	it("use case: two seeks before the break starts are one trip: the second's latest cue replaces the first's", () => {
		const { tracker, due } = makeTracker();
		tracker.playhead(4);
		tracker.playhead(1196);

		tracker.playhead(2696);

		expect(due()).toEqual([2236]);
	});

	it("use case: after that break, a seek back to just before a skipped cue makes nothing due, and playback crossing it makes it due", () => {
		const { tracker, due } = makeTracker();
		tracker.playhead(4);
		tracker.playhead(1796);
		tracker.markPlayed(1383);
		playThrough(tracker, 1796, 1797);

		tracker.playhead(840);
		expect(due()).toEqual([]);
		playThrough(tracker, 840.25, 854);

		expect(due()).toEqual([854]);
	});

	it("use case: seek to the end, back to the start: every cue the seek skipped is due as playback reaches it", () => {
		const { tracker, due } = makeTracker();
		tracker.playhead(4);
		tracker.playhead(3100); // IMA plays 50:00, the latest it skipped
		tracker.markPlayed(3000);
		playThrough(tracker, 3100, 3101);

		tracker.playhead(0);
		const dueOnTheWay: number[] = [];
		for (let time = 0.25; time <= 3010; time += 0.25) {
			tracker.playhead(time);
			due().forEach(cue => {
				if (!dueOnTheWay.includes(cue)) {
					dueOnTheWay.push(cue);
				}
				tracker.markPlayed(cue); // IMA plays it
			});
		}

		expect(dueOnTheWay).toEqual([205, 854, 1383, 2236]);
	});

	it("use case: a break that played is never due again, however the playhead comes back to it", () => {
		const { tracker, due } = makeTracker();
		playThrough(tracker, 200, 210);
		tracker.markPlayed(205);

		tracker.playhead(100);
		playThrough(tracker, 100.25, 210);
		tracker.playhead(150);
		tracker.playhead(300);

		expect(due()).toEqual([]);
	});

	it("a cue playback went through is no candidate for a later forward seek: IMA already fired it", () => {
		const { tracker, due } = makeTracker();
		playThrough(tracker, 200, 210); // 205 fired, say with no fill

		tracker.playhead(100);
		tracker.playhead(300);

		expect(due()).toEqual([]);
	});

	it("a cue IMA went for out of turn and that was dropped is spent: passed, and no candidate for a later seek", () => {
		const { tracker, due, passed } = makeTracker();
		tracker.playhead(4);
		tracker.playhead(1796);
		tracker.markPlayed(1383);
		playThrough(tracker, 1796, 1797);
		tracker.playhead(840);

		tracker.markDropped(205); // IMA's snapback, backwards
		expect(passed()).toEqual([205, 1383]);
		tracker.playhead(100);
		tracker.playhead(300);

		expect(due()).toEqual([]);
	});

	it("a cue that playback went through with no fill stays due until the next forward seek, then passes", () => {
		const { tracker, due, passed } = makeTracker();
		playThrough(tracker, 200, 210);
		expect(due()).toEqual([205]);
		expect(passed()).toEqual([205]);

		tracker.playhead(600);

		expect(due()).toEqual([]);
	});

	it("reads a forward move of 2 s as playback and one just over it as a seek", () => {
		const { tracker, due } = makeTracker([0, 100, 101, -1]);
		tracker.playhead(98.5);
		tracker.playhead(100.5);
		expect(due()).toEqual([100, 101]); // playback, 101 within the lookahead

		const seek = makeTracker([0, 100, 101, -1]);
		seek.tracker.playhead(98.5);
		seek.tracker.playhead(100.75);
		expect(seek.due()).toEqual([100]); // a seek: the cue it skipped is due, the one past the landing is not reached
	});

	it("ignores the preroll and the postroll cue points", () => {
		const { tracker } = makeTracker([0, -1]);
		tracker.playhead(0);

		tracker.playhead(4000);

		expect(tracker.isDue(0)).toBe(false);
		expect(tracker.isDue(-1)).toBe(false);
	});

	it("use case: resumed at 35:00, nothing is due at once, and a seek to 50:00 leaves 40:00 due", () => {
		const { tracker, due } = makeTracker([0, 20 * MINUTE, 40 * MINUTE, -1]);
		playThrough(tracker, 35 * MINUTE, 35 * MINUTE + 10);
		expect(due()).toEqual([]);

		tracker.playhead(50 * MINUTE);

		expect(due()).toEqual([40 * MINUTE]);
	});

	it("a seek landing exactly on a cue makes that cue the due one", () => {
		const { tracker, due } = makeTracker();
		tracker.playhead(4);

		tracker.playhead(1383);

		expect(due()).toEqual([1383]);
	});

	it("use case: after a seek back, a forward seek over cues an earlier seek skipped makes the latest of them due", () => {
		const { tracker, due } = makeTracker();
		tracker.playhead(4);
		tracker.playhead(1796);
		tracker.markPlayed(1383);
		playThrough(tracker, 1796, 1797);

		tracker.playhead(100);
		tracker.playhead(900);

		expect(due()).toEqual([854]);
	});

	it("use case: a background tab reading every 3 s: the cue each gap crosses is due as the latest one skipped", () => {
		const { tracker, due } = makeTracker();
		tracker.playhead(200);

		tracker.playhead(203);
		expect(due()).toEqual([]);
		tracker.playhead(206);

		expect(due()).toEqual([205]);
	});

	it("IMA polling the landing while it fetches the ad keeps the skipped cue due", () => {
		const { tracker, due } = makeTracker();
		tracker.playhead(4);
		tracker.playhead(1796);

		for (let poll = 0; poll < 20; poll += 1) {
			tracker.playhead(1796);
		}

		expect(due()).toEqual([1383]);
	});

	it("a small step back right before a cue does not reach it: only forward reads do", () => {
		const { tracker, due } = makeTracker([0, 100.25, -1]);
		tracker.playhead(100);

		tracker.playhead(99.75);

		expect(due()).toEqual([]);
	});
});

describe("MidrollTracker: cues ahead of the playhead", () => {
	it("a cue the playhead has not reached is ahead, and stops being so once a read reaches it", () => {
		const { tracker } = makeTracker();
		playThrough(tracker, 190, 197);
		expect(tracker.isAhead(205)).toBe(true);

		playThrough(tracker, 197.25, 205);

		expect(tracker.isAhead(205)).toBe(false);
		expect(tracker.isAhead(854)).toBe(true);
	});

	it("after a seek back, the cues past the landing are ahead again: IMA preloads them as playback comes", () => {
		const { tracker } = makeTracker();
		tracker.playhead(4);
		tracker.playhead(1796);

		tracker.playhead(840);

		expect(tracker.isAhead(854)).toBe(true);
		expect(tracker.isAhead(205)).toBe(false);
	});

	it("nothing is ahead before IMA's first read", () => {
		const { tracker } = makeTracker();

		expect(tracker.isAhead(854)).toBe(false);
	});
});

describe("MidrollTracker: one break per trip", () => {
	it("use case: a seek made while a seek's break plays, with no playback since, is the same trip: nothing more is due", () => {
		const { tracker, due, passed } = makeTracker();
		tracker.playhead(4);
		tracker.playhead(1196);
		tracker.markPlayed(854);

		tracker.playhead(1196); // IMA reads the landing again as the break ends
		tracker.playhead(2696);

		expect(due()).toEqual([]);
		expect(passed()).toEqual([854]); // 1383 and 2236 stay pending
	});

	it("once the content plays on after the break, the next seek is a trip of its own", () => {
		const { tracker, due } = makeTracker();
		tracker.playhead(4);
		tracker.playhead(1196);
		tracker.markPlayed(854);
		playThrough(tracker, 1196, 1197);

		tracker.playhead(2696);

		expect(due()).toEqual([2236]);
	});

	it("a break that playback reached and played: a seek before the content moves on gets no second break", () => {
		const { tracker, due } = makeTracker();
		playThrough(tracker, 200, 205);
		tracker.markPlayed(205);

		tracker.playhead(1796);

		expect(due()).toEqual([]);
	});

	it("a seek back after the break does not end the trip; playback after it does", () => {
		const { tracker, due } = makeTracker();
		tracker.playhead(4);
		tracker.playhead(1196);
		tracker.markPlayed(854);

		tracker.playhead(600);
		tracker.playhead(2696);
		expect(due()).toEqual([]);

		tracker.playhead(2696.25);
		tracker.playhead(3500);
		expect(due()).toEqual([3000]);
	});
});

// Decided 24/11/2026 (docs/plans/040, decision 5): dropping the cue IMA goes for on a seek back spends it for good.
describe("MidrollTracker: seeks back", () => {
	/** Seek from the start to 40:50: IMA plays 40:00, the latest one skipped, and the content plays on. */
	function pastTheLastCut(isPlayable?: (cue: number) => boolean) {
		const session = makeTracker(GAM_CUES, isPlayable);
		session.tracker.playhead(4);
		session.tracker.playhead(2450);
		session.tracker.markPlayed(2400);
		playThrough(session.tracker, 2450.25, 2451);
		return session;
	}

	it("use case: back to just after each cut, the one IMA goes for is due at once, and its mark goes only when it plays", () => {
		const { tracker, due, passed } = pastTheLastCut();

		const dueOnEachClick = [1810, 1210, 610].map(landing => {
			tracker.playhead(landing);
			const dueNow = due();
			expect(passed()).not.toContain(dueNow[0]);
			dueNow.forEach(cue => tracker.markPlayed(cue));
			playThrough(tracker, landing + 0.25, landing + 1);
			return dueNow;
		});

		expect(dueOnEachClick).toEqual([[1800], [1200], [600]]);
	});

	it("use case: back to 29:50, 30:00 is pending ten seconds ahead: 20:00 is not due, and 30:00 is when playback reaches it", () => {
		const { tracker, due } = pastTheLastCut();

		tracker.playhead(1790);
		expect(due()).toEqual([]);
		tracker.markDropped(1200); // IMA went for 20:00 and the provider dropped it
		playThrough(tracker, 1790.25, 1800);

		expect(due()).toEqual([1800]);
	});

	it("use case: then back to 19:50, with nothing pending a minute ahead, 10:00 is due at once", () => {
		const { tracker, due } = pastTheLastCut();
		tracker.playhead(1790);
		tracker.markDropped(1200);
		playThrough(tracker, 1790.25, 1800);
		tracker.markPlayed(1800);
		playThrough(tracker, 1800.25, 1801);

		tracker.playhead(1190);

		expect(due()).toEqual([600]);
	});

	it("a pending cue exactly a minute ahead still holds the one behind; one just past the minute does not", () => {
		const held = pastTheLastCut();
		held.tracker.playhead(1740);
		expect(held.due()).toEqual([]);

		const free = pastTheLastCut();
		free.tracker.playhead(1739.75);
		expect(free.due()).toEqual([1200]);
	});

	it("a cue ahead the session cannot play does not hold the one behind", () => {
		const { tracker, due } = pastTheLastCut(cue => cue !== 1800);

		tracker.playhead(1790);

		expect(due()).toEqual([1200]);
	});

	it("the cue IMA goes for is not due when the session cannot play it, and no earlier one replaces it", () => {
		const { tracker, due } = pastTheLastCut(cue => cue !== 1800);

		tracker.playhead(1810);

		expect(due()).toEqual([]);
	});

	it("a seek back before every pending cue makes nothing due", () => {
		const { tracker, due } = pastTheLastCut();

		tracker.playhead(590);

		expect(due()).toEqual([]);
	});

	it("a seek back right after a break, before the content plays on, is the same trip: nothing is due", () => {
		const { tracker, due } = makeTracker(GAM_CUES);
		tracker.playhead(4);
		tracker.playhead(2450);
		tracker.markPlayed(2400);

		tracker.playhead(1810);

		expect(due()).toEqual([]);
	});

	it("a seek back landing right on a cut makes that cut the due one", () => {
		const { tracker, due } = pastTheLastCut();

		tracker.playhead(1800);

		expect(due()).toEqual([1800]);
	});

	it("a cut ahead that already played does not hold the one behind", () => {
		const { tracker, due } = pastTheLastCut();
		tracker.playhead(1810);
		tracker.markPlayed(1800);
		playThrough(tracker, 1810.25, 1811);

		tracker.playhead(1790);

		expect(due()).toEqual([1200]);
	});

	it("a cut ahead that IMA already fired with no fill does not hold the one behind", () => {
		const { tracker, due } = pastTheLastCut();
		tracker.playhead(1790);
		tracker.markDropped(1200);
		playThrough(tracker, 1790.25, 1801); // 30:00 crossed with no fill: fired, never played

		tracker.playhead(1190);

		expect(due()).toEqual([600]);
	});

	it("two seeks back before the break starts are one trip: only the second landing's cut is due", () => {
		const { tracker, due } = pastTheLastCut();
		tracker.playhead(1810);

		tracker.playhead(1210);

		expect(due()).toEqual([1200]);
	});

	it("after the cut a seek back played, a further seek back before the content moves on gets nothing", () => {
		const { tracker, due } = pastTheLastCut();
		tracker.playhead(1810);
		tracker.markPlayed(1800);

		tracker.playhead(1210);

		expect(due()).toEqual([]);
	});

	it("a cut a seek back played leaves the cuts behind it pending: the next click back plays the next one", () => {
		const { tracker, due, passed } = pastTheLastCut();
		tracker.playhead(1810);
		tracker.markPlayed(1800);
		playThrough(tracker, 1810.25, 1811);

		expect(passed()).toEqual([1800, 2400]);
		tracker.playhead(1210);
		expect(due()).toEqual([1200]);
	});

	it("a small step back right before a due cut clears it until the next read reaches it again", () => {
		const { tracker, due } = makeTracker(GAM_CUES);
		playThrough(tracker, 595, 599.75);
		expect(due()).toEqual([600]); // within the playback lookahead

		tracker.playhead(599.5);
		expect(due()).toEqual([]);
		tracker.playhead(600);

		expect(due()).toEqual([600]);
	});

	it("a seek back fires no onCuesPassed: nothing was crossed by playback", () => {
		const { tracker, onCuesPassed } = pastTheLastCut();
		onCuesPassed.mockClear();

		tracker.playhead(1810);

		expect(onCuesPassed).not.toHaveBeenCalled();
	});

	it("a seek back drops what was due before it: a seek's cue IMA had not started yet is no longer due", () => {
		const { tracker, due } = makeTracker(GAM_CUES);
		tracker.playhead(4);
		tracker.playhead(2450);

		tracker.playhead(1810);

		expect(due()).toEqual([1800]);
	});
});

describe("MidrollTracker: the cues that will not play any more, for the progress-bar marks", () => {
	it("a cue is passed once playback goes through it or its break plays, not when a seek skips it", () => {
		const { tracker, passed } = makeTracker();
		playThrough(tracker, 200, 205);
		tracker.playhead(1796);
		expect(passed()).toEqual([205]);

		tracker.markPlayed(1383);

		expect(passed()).toEqual([205, 1383]);
	});

	it("fires onCuesPassed once, at the playback read that first goes through cues, and never on a seek", () => {
		const { tracker, onCuesPassed } = makeTracker();
		playThrough(tracker, 200, 210);
		expect(onCuesPassed).toHaveBeenCalledTimes(1);

		tracker.playhead(100);
		playThrough(tracker, 100.25, 210);
		expect(onCuesPassed).toHaveBeenCalledTimes(1);

		tracker.playhead(1796);
		expect(onCuesPassed).toHaveBeenCalledTimes(1);
		playThrough(tracker, 1796.25, 2240);
		expect(onCuesPassed).toHaveBeenCalledTimes(2);
	});
});

describe("MidrollTracker: invariants over seeded random walks", () => {
	it("the walks reach every case these invariants are about", () => {
		const reached = {
			seeksOverSeveralCues: 0,
			seeksBackOverCues: 0,
			playbackReachingASkippedCue: 0,
			breaksPlayed: 0,
			breaksDropped: 0,
			unplayableLatest: 0,
			seeksInATripThatPlayedItsBreak: 0,
			readsInPlace: 0,
			seeksBackWithTheCueBehindDue: 0,
			seeksBackWaitingForANearCue: 0,
		};
		WALK_SEEDS.forEach(seed =>
			walk(seed, step => {
				const { lastRead, tripPlayed, fired, played } = step.before;
				const range = step.midrolls.filter(
					cue => cue > (lastRead ?? 0) && cue <= step.time
				);
				const isPending = (cue: number) => !fired.has(cue) && !played.has(cue);
				if (step.kind === "seek back" && step.dueAfter.length) {
					reached.seeksBackWithTheCueBehindDue += 1;
				}
				if (
					step.kind === "seek back" &&
					!tripPlayed &&
					step.midrolls.some(cue => cue <= step.time && isPending(cue)) &&
					step.midrolls.some(
						cue =>
							cue > step.time &&
							cue - step.time <= NEAR_CUE &&
							isPending(cue) &&
							step.isPlayable(cue)
					)
				) {
					reached.seeksBackWaitingForANearCue += 1;
				}
				if (step.kind === "seek forward" && range.length > 1) {
					reached.seeksOverSeveralCues += 1;
				}
				if (
					step.kind === "seek forward" &&
					range.length &&
					!step.isPlayable(Math.max(...range))
				) {
					reached.unplayableLatest += 1;
				}
				if (step.kind === "seek forward" && range.length && tripPlayed) {
					reached.seeksInATripThatPlayedItsBreak += 1;
				}
				if (
					step.kind === "seek back" &&
					step.midrolls.some(cue => cue > step.time && cue <= (lastRead ?? 0))
				) {
					reached.seeksBackOverCues += 1;
				}
				if (
					step.kind === "playback" &&
					range.some(
						cue => !fired.has(cue) && !played.has(cue) && step.before.lastRead !== null
					)
				) {
					reached.playbackReachingASkippedCue += 1;
				}
				if (step.kind === "break played") {
					reached.breaksPlayed += 1;
				}
				if (step.kind === "break dropped") {
					reached.breaksDropped += 1;
				}
				if (step.kind === "read in place") {
					reached.readsInPlace += 1;
				}
				return undefined;
			})
		);

		Object.entries(reached).forEach(([name, times]) =>
			expect({ name, enough: times >= 10 }).toEqual({ name, enough: true })
		);
	});

	it("the cues due after every step are exactly the model's", () => {
		const violations = violationsOf(step => {
			const expected = sorted(
				step.midrolls.filter(cue => step.after.lastRead === null || step.after.due.has(cue))
			);
			return JSON.stringify(step.dueAfter) === JSON.stringify(expected)
				? undefined
				: `due ${step.dueAfter}, model ${expected}`;
		});

		expect(violations).toEqual([]);
	});

	it("IMA always reads the real content time", () => {
		expect(
			violationsOf(step =>
				isRead(step) && step.returned !== step.time ? `read ${step.returned}` : undefined
			)
		).toEqual([]);
	});

	it("a forward seek leaves at most one cue due, and none when its trip already played a break", () => {
		const violations = violationsOf(step => {
			const { lastRead, tripPlayed } = step.before;
			if (step.kind !== "seek forward" || lastRead === null || step.time - lastRead <= 2) {
				return undefined;
			}
			if (step.dueAfter.length > 1) {
				return `${step.dueAfter} due`;
			}
			return tripPlayed && step.dueAfter.length
				? `${step.dueAfter} due in a trip that played its break`
				: undefined;
		});

		expect(violations).toEqual([]);
	});

	it("a seek back leaves due at most the cue IMA goes for, and none after its trip's break or with one pending a minute ahead", () => {
		const violations = violationsOf(step => {
			if (step.kind !== "seek back") {
				return undefined;
			}
			const { played, fired, tripPlayed } = step.before;
			const isPending = (cue: number) => !played.has(cue) && !fired.has(cue);
			const behind = step.midrolls.filter(cue => cue <= step.time && isPending(cue));
			const target = behind.length ? Math.max(...behind) : undefined;
			const others = step.dueAfter.filter(cue => cue !== target);
			if (others.length) {
				return `${others} due, IMA goes for ${target}`;
			}
			if (!step.dueAfter.length) {
				return undefined;
			}
			if (tripPlayed) {
				return `${target} due in a trip that played its break`;
			}
			const near = step.midrolls.find(
				cue =>
					cue > step.time &&
					cue - step.time <= NEAR_CUE &&
					isPending(cue) &&
					step.isPlayable(cue)
			);
			return near === undefined
				? undefined
				: `${target} due with ${near} pending ${near - step.time} s ahead`;
		});

		expect(violations).toEqual([]);
	});

	it("a cue due after a seek back lies at or behind the landing, and IMA never fired nor played it", () => {
		const violations = violationsOf(step => {
			if (step.kind !== "seek back") {
				return undefined;
			}
			const { played, fired } = step.before;
			const wrong = step.dueAfter.filter(
				cue => cue > step.time || played.has(cue) || fired.has(cue)
			);
			return wrong.length ? `${wrong} due` : undefined;
		});

		expect(violations).toEqual([]);
	});

	it("a seek back out of a played trip, with the cue IMA goes for playable and none pending a minute ahead, always makes it due", () => {
		const violations = violationsOf(step => {
			if (step.kind !== "seek back" || step.before.tripPlayed) {
				return undefined;
			}
			const { played, fired } = step.before;
			const isPending = (cue: number) => !played.has(cue) && !fired.has(cue);
			const behind = step.midrolls.filter(cue => cue <= step.time && isPending(cue));
			if (!behind.length) {
				return undefined;
			}
			const target = Math.max(...behind);
			const isHeld = step.midrolls.some(
				cue =>
					cue > step.time &&
					cue - step.time <= NEAR_CUE &&
					isPending(cue) &&
					step.isPlayable(cue)
			);
			if (isHeld || !step.isPlayable(target)) {
				return undefined;
			}
			return step.dueAfter.includes(target) ? undefined : `${target} not due`;
		});

		expect(violations).toEqual([]);
	});

	it("a break that played is never due again", () => {
		const violations = violationsOf(step => {
			const again = step.dueAfter.filter(cue => step.after.played.has(cue));
			return again.length ? `${again} due after its break` : undefined;
		});

		expect(violations).toEqual([]);
	});

	it("a cue a seek skipped stays pending: playback reaching it later makes it due", () => {
		const violations = violationsOf(step => {
			const { lastRead, played } = step.before;
			if (step.kind !== "playback" || lastRead === null) {
				return undefined;
			}
			const reached = step.midrolls.filter(
				cue => cue > lastRead && cue <= step.time && !played.has(cue)
			);
			const missing = reached.filter(cue => !step.dueAfter.includes(cue));
			return missing.length ? `${missing} reached but not due` : undefined;
		});

		expect(violations).toEqual([]);
	});

	it("isPassed holds exactly for the cues played or fired by IMA, and never goes back to false", () => {
		const violations = violationsOf(step => {
			const expected = sorted(
				step.midrolls.filter(cue => step.after.played.has(cue) || step.after.fired.has(cue))
			);
			const lost = step.midrolls.filter(
				cue =>
					(step.before.played.has(cue) || step.before.fired.has(cue)) &&
					!step.passedAfter.includes(cue)
			);
			if (lost.length) {
				return `${lost} no longer passed`;
			}
			return JSON.stringify(step.passedAfter) === JSON.stringify(expected)
				? undefined
				: `passed ${step.passedAfter}, model ${expected}`;
		});

		expect(violations).toEqual([]);
	});

	it("isAhead holds exactly for the cues past the last read", () => {
		const violations = violationsOf(step => {
			const { lastRead } = step.after;
			const expected = lastRead === null ? [] : step.midrolls.filter(cue => cue > lastRead);
			return JSON.stringify(step.aheadAfter) === JSON.stringify(expected)
				? undefined
				: `ahead ${step.aheadAfter}, expected ${expected}`;
		});

		expect(violations).toEqual([]);
	});

	it("onCuesPassed fires once at each playback read that first goes through cues, and at no other step", () => {
		const violations = violationsOf(step => {
			const firstCrossed = isRead(step)
				? step.midrolls.filter(
						cue => step.after.fired.has(cue) && !step.before.fired.has(cue)
					)
				: [];
			const expected = firstCrossed.length ? 1 : 0;
			return step.cuesPassedCalls === expected
				? undefined
				: `${step.cuesPassedCalls} calls, ${expected} expected`;
		});

		expect(violations).toEqual([]);
	});
});
