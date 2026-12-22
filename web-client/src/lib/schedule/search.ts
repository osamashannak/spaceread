import {overlaps, type Choice, type Slot} from "./choices.ts";

export interface Preferences {
    avoidEarly?: boolean;
    /** A weekday to keep free, where 0 is Sunday. */
    dayOff?: number;
    shortGaps?: boolean;
    /** Professors to keep, by course. Use the `professor` of a choice. */
    keepProfessors?: Record<string, string>;
}

export type Goal = "best_overall" | "fewest_days" | "best_professors";

export const EARLY_BEFORE = 9 * 60;
// An hour between classes is a break. Anything longer is waiting around.
export const COMFORTABLE_GAP = 60;
// More classes than this makes for a long day on campus.
const COMFORTABLE_CLASSES = 3;

// Schedules are compared by problems first, then by the student's preferences,
// then by the goal. Each level outweighs everything below it.
const PROBLEM = 1e6;
const PREFERENCE = 1e4;
const UNREGISTRABLE = 10; // full, restricted, or missing its lab
const EXAM_CLASH = 4;

const GOAL_WEIGHTS: Record<Goal, {day: number; star: number}> = {
    best_overall: {day: 4, star: 10},
    fewest_days: {day: 100, star: 10},
    best_professors: {day: 4, star: 200},
};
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

export interface Found {
    choices: Choice[];
    /** Lower is better. Only comparable between schedules found for the same goal. */
    cost: number;
}

/** Whether a schedule has no more problems or unmet preferences than the best one. */
export function isAsUsable(schedule: Found, best: Found): boolean {
    return schedule.cost - best.cost < PREFERENCE;
}

/** Finds the best schedules for a goal, best first. */
export function findBest(problem: Problem, goal: Goal, preferences: Preferences, limit: number): Found[] {
    const {courses, clashes, examClashes, size} = problem;
    const weights = GOAL_WEIGHTS[goal];
    const ranked = courses.map((candidates) => candidates
        .map((candidate) => ({...candidate, cost: choiceCost(candidate.choice, preferences, weights.star / courses.length)}))
        .sort((a, b) => a.cost - b.cost));
    // The least the remaining courses can add, used to abandon hopeless schedules.
    const remaining = new Array<number>(courses.length + 1).fill(0);
    for (let i = courses.length - 1; i >= 0; i--) {
        remaining[i] = remaining[i + 1] + (ranked[i][0]?.cost ?? 0);
    }

    const best: Found[] = [];
    const picked: (typeof ranked)[number] = [];
    let steps = 0;
    const cutoff = () => best.length < limit ? Infinity : best[best.length - 1].cost;

    const visit = (depth: number, cost: number, days: number) => {
        if (depth === ranked.length) {
            const choices = picked.map(({choice}) => choice);
            const total = cost + weights.day * bitCount(days) + gapCost(choices, preferences) + longDayCost(choices);
            if (total < cutoff()) {
                best.push({cost: total, choices});
                best.sort((a, b) => a.cost - b.cost);
                best.length = Math.min(best.length, limit);
            }
            return;
        }
        for (const candidate of ranked[depth]) {
            const minimum = cost + candidate.cost + remaining[depth + 1];
            if (minimum + weights.day * bitCount(days) >= cutoff() || (++steps > MAX_STEPS && best.length)) {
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
            if (clashing || minimum + examCost + weights.day * bitCount(nextDays) >= cutoff()) {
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

function gapCost(choices: Choice[], preferences: Preferences): number {
    const long = campusGaps(choices).filter((gap) => gap > COMFORTABLE_GAP);
    const hours = long.reduce((total, gap) => total + (gap - COMFORTABLE_GAP) / 60, 0);
    return hours * GAP_HOUR + (preferences.shortGaps ? hours * PREFERENCE : 0);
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
export function campusGaps(choices: Choice[]): number[] {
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
