import {overlaps, type Choice, type Slot} from "./choices.ts";

export interface Preferences {
    avoidEarly?: boolean;
    fewerDays?: boolean;
    bestProfessors?: boolean;
    /** A weekday to keep free, where 0 is Sunday. */
    dayOff?: number;
    /** Professors to keep, by course. Use the `professor` of a choice. */
    keepProfessors?: Record<string, string>;
}

export const EARLY_BEFORE = 9 * 60;
// An hour between classes is a break. Anything longer is waiting around.
const COMFORTABLE_GAP = 60;
// More classes than this makes for a long day on campus.
const COMFORTABLE_CLASSES = 3;

// Schedules are compared by problems first, then by what the student asked to
// avoid, then by how good they are. Each level outweighs everything below it.
const PROBLEM = 1e6;
const PREFERENCE = 1e4;
const UNREGISTRABLE = 10; // full, restricted, or missing its lab
const EXAM_CLASH = 4;

const DAY = {normal: 4, preferred: 100};
const STAR = {normal: 10, preferred: 200};
const EARLY_CLASS = 1.5;
const GAP_HOUR = 1.5;
const EXTRA_CLASS = 4;

// Settles for what was found so far. Real course lists stay far below this.
const MAX_STEPS = 500_000;

interface Candidate {
    choice: Choice;
    index: number;
    /** How many choices look exactly like this one to a student. */
    copies: number;
    days: number;
}

export interface Problem {
    courses: Candidate[][];
    clashes: Uint8Array;
    examClashes: Uint8Array;
    size: number;
}

/** Works out once which choices can't go together, so searches are quick. */
export function prepare(choicesByCourse: Choice[][]): Problem {
    let index = 0;
    const courses = choicesByCourse
        .map((choices) => mergeCopies(choices).map(({choice, copies}) => ({
            choice, copies, index: index++, days: campusDays(choice.classes),
        })))
        // The most limited course goes first, so dead ends show up early.
        .sort((a, b) => a.length - b.length);

    const all = courses.flat();
    const size = index;
    const clashes = new Uint8Array(size * size);
    const examClashes = new Uint8Array(size * size);
    for (const a of all) {
        for (const b of all) {
            if (a.choice.course !== b.choice.course) {
                clashes[a.index * size + b.index] = Number(!compatible(a.choice, b.choice));
                examClashes[a.index * size + b.index] = Number(overlaps(a.choice.exams, b.choice.exams));
            }
        }
    }
    return {courses, clashes, examClashes, size};
}

export function compatible(a: Choice, b: Choice): boolean {
    return !(a.campus && b.campus && a.campus !== b.campus) && !overlaps(a.classes, b.classes);
}

function mergeCopies(choices: Choice[]): {choice: Choice; copies: number}[] {
    const merged = new Map<string, {choice: Choice; copies: number}>();
    for (const choice of choices) {
        const key = JSON.stringify([
            choice.classes, choice.exams, choice.professor, choice.creditHours,
            choice.campus, choice.full, choice.restriction, choice.missingLink,
        ]);
        const existing = merged.get(key);
        if (!existing) {
            merged.set(key, {choice, copies: 1});
            continue;
        }
        existing.copies++;
        if (seats(choice) > seats(existing.choice)) {
            existing.choice = choice;
        }
    }
    return Array.from(merged.values());
}

function seats(choice: Choice): number {
    return Math.min(...choice.sections.map((section) => section.seats_available));
}

/** Finds the best schedule, or null when the courses don't fit together. */
export function findBest({courses, clashes, examClashes, size}: Problem, preferences: Preferences): Choice[] | null {
    const dayCost = preferences.fewerDays ? DAY.preferred : DAY.normal;
    const starCost = preferences.bestProfessors ? STAR.preferred : STAR.normal;
    const ranked = courses.map((candidates) => candidates
        .map((candidate) => ({...candidate, cost: choiceCost(candidate.choice, preferences, starCost / courses.length)}))
        .sort((a, b) => a.cost - b.cost));
    // The least the remaining courses can add, used to abandon hopeless schedules.
    const remaining = new Array<number>(courses.length + 1).fill(0);
    for (let i = courses.length - 1; i >= 0; i--) {
        remaining[i] = remaining[i + 1] + (ranked[i][0]?.cost ?? 0);
    }

    let best: Choice[] | null = null;
    let lowest = Infinity;
    const picked: (typeof ranked)[number] = [];
    let steps = 0;

    const visit = (depth: number, cost: number, days: number) => {
        if (depth === ranked.length) {
            const choices = picked.map(({choice}) => choice);
            const total = cost + dayCost * bitCount(days) + gapCost(choices) + longDayCost(choices);
            if (total < lowest) {
                lowest = total;
                best = choices;
            }
            return;
        }
        for (const candidate of ranked[depth]) {
            const minimum = cost + candidate.cost + remaining[depth + 1];
            if (minimum + dayCost * bitCount(days) >= lowest || (++steps > MAX_STEPS && best)) {
                break;
            }
            let exams = 0;
            let clashing = false;
            for (const other of picked) {
                const pair = other.index * size + candidate.index;
                clashing ||= clashes[pair] === 1;
                exams += examClashes[pair];
            }
            const nextDays = days | candidate.days;
            const examCost = exams * EXAM_CLASH * PROBLEM;
            if (clashing || minimum + examCost + dayCost * bitCount(nextDays) >= lowest) {
                continue;
            }
            picked.push(candidate);
            visit(depth + 1, cost + candidate.cost + examCost, nextDays);
            picked.pop();
        }
    };
    visit(0, 0, 0);
    return best;
}

/** Counts schedules without clashes, stopping at the limit. */
export function countSchedules({courses, clashes, size}: Problem, limit: number): number {
    const picked: number[] = [];
    let steps = 0;
    let found = false;
    const visit = (depth: number): number => {
        if (depth === courses.length) {
            found = true;
            return 1;
        }
        let total = 0;
        for (const {index, copies} of courses[depth]) {
            if (total >= limit || (++steps > MAX_STEPS && found)) {
                break;
            }
            if (picked.some((other) => clashes[other * size + index] === 1)) {
                continue;
            }
            picked.push(index);
            total += copies * visit(depth + 1);
            picked.pop();
        }
        return Math.min(total, limit);
    };
    return visit(0);
}

function choiceCost(choice: Choice, preferences: Preferences, star: number): number {
    const unregistrable = Number(choice.full) + Number(choice.restriction !== null) + Number(choice.missingLink);
    const early = earlyClasses(choice.classes);
    const kept = preferences.keepProfessors?.[choice.course];
    const unmet = (preferences.avoidEarly ? early : 0)
        + (preferences.dayOff === undefined ? 0 : choice.classes.filter(({day}) => day === preferences.dayOff).length)
        + (kept !== undefined && kept !== choice.professor ? 20 : 0);
    return unregistrable * UNREGISTRABLE * PROBLEM + unmet * PREFERENCE + (5 - choice.fairScore) * star + early * EARLY_CLASS;
}

function gapCost(choices: Choice[]): number {
    return campusGaps(choices).reduce((total, gap) => total + Math.max(0, gap - COMFORTABLE_GAP) / 60, 0) * GAP_HOUR;
}

function longDayCost(choices: Choice[]): number {
    const perDay = new Array<number>(7).fill(0);
    for (const slot of choices.flatMap((choice) => choice.classes)) {
        perDay[slot.day]++;
    }
    return perDay.reduce((total, classes) => total + Math.max(0, classes - COMFORTABLE_CLASSES), 0) * EXTRA_CLASS;
}

export function earlyClasses(classes: Slot[]): number {
    return classes.filter(({start}) => start < EARLY_BEFORE).length;
}

/** Minutes between consecutive classes on campus, across the week. */
function campusGaps(choices: Choice[]): number[] {
    const gaps: number[] = [];
    const classes = choices.flatMap((choice) => choice.classes).filter(({onCampus}) => onCampus);
    for (let day = 0; day < 7; day++) {
        const today = classes.filter((slot) => slot.day === day).sort((a, b) => a.start - b.start);
        for (let i = 1; i < today.length; i++) {
            gaps.push(Math.max(0, today[i].start - today[i - 1].end));
        }
    }
    return gaps;
}

/** The days a student has to be on campus, one bit per day. */
export function campusDays(classes: Slot[]): number {
    return classes.reduce((days, slot) => slot.onCampus ? days | 1 << slot.day : days, 0);
}

function bitCount(bits: number): number {
    let count = 0;
    for (; bits; bits &= bits - 1) {
        count++;
    }
    return count;
}
