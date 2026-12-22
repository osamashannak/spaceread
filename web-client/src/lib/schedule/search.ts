import {overlaps, type Choice, type Slot} from "./choices.ts";

export interface Preferences {
    avoidEarly?: boolean;
    fewerDays?: boolean;
    bestProfessors?: boolean;
    shortGaps?: boolean;
    /** A weekday to keep free, where 0 is Sunday. */
    dayOff?: number;
    /** Professors to keep, by course. Use the `professor` of a choice. */
    keepProfessors?: Record<string, string>;
}

export const EARLY_BEFORE = 9 * 60;
// An hour between classes is a break. Anything longer is waiting around.
const LONGEST_BREAK = 60;
// More classes than this makes for a long day on campus.
const COMFORTABLE_CLASSES = 3;

// Schedules are compared by problems first, then by what the student asked to
// avoid, then by how good they are. Each level outweighs everything below it.
const PROBLEM = 1e9;
const PREFERENCE = 1e6;
const UNREGISTRABLE = 10; // full, restricted, or missing its lab
const EXAM_CLASH = 4;

const DAY = {normal: 4, preferred: 5000};
const STAR = {normal: 10, preferred: 10_000};
const GAP_HOUR = {normal: 1.5, preferred: 1500};
const EARLY_CLASS = 1.5;
const EXTRA_CLASS = 4;
// Moving a course is worth it for what the student asked for, not for anything else.
const MOVE = 200;
// The most that days and gaps can add to how rough a week is.
const ROUGHEST = 80;
const ROUGH_STAR = 2.5;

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

/**
 * Finds the best schedule, or null when the courses don't fit together. With a
 * schedule to start from, it only moves the courses it has to.
 */
export function findBest(problem: Problem, preferences: Preferences, start?: Choice[]): Choice[] | null {
    const best = findPreferred(problem, preferences, start);
    const {dayOff} = preferences;
    // A day with one class left isn't off, so if it can't be free it isn't worth moving anything.
    return dayOff !== undefined && best?.some(({classes}) => classes.some(({day}) => day === dayOff))
        ? findPreferred(problem, {...preferences, dayOff: undefined}, start)
        : best;
}

function findPreferred(problem: Problem, preferences: Preferences, start?: Choice[]): Choice[] | null {
    const starCost = (preferences.bestProfessors ? STAR.preferred : STAR.normal) / problem.courses.length;
    const dayCost = preferences.fewerDays ? DAY.preferred : DAY.normal;
    const gapCost = preferences.shortGaps ? GAP_HOUR.preferred : GAP_HOUR.normal;
    return search(problem, {
        ofChoice: (choice) => problemCost(choice) + unmetCost(choice, preferences) + moveCost(choice, start)
            + (5 - choice.fairScore) * starCost + earlyClasses(choice.classes) * EARLY_CLASS,
        ofWeek: (choices, days) => dayCost * days + gapCost * waitingHours(choices) + longDayCost(choices),
        leastOfWeek: (days) => dayCost * days,
    });
}

/**
 * Finds a schedule that works but leaves a lot to improve: early starts, long
 * waits, more days and lower scores. Courses are placed in the order they were
 * added, so adding one doesn't reshuffle the rest.
 */
export function findRough(problem: Problem, order: string[]): Choice[] | null {
    let rough: Choice[] | null = [];
    for (let count = 1; count <= order.length && rough; count++) {
        const start: Choice[] = rough;
        const courses = problem.courses.filter(([{choice}]) => order.indexOf(choice.course) < count);
        rough = search({...problem, courses}, {
            ofChoice: (choice) => problemCost(choice) + (start.some(({course}) => course === choice.course) ? moveCost(choice, start) : 0)
                - (5 - choice.fairScore) * ROUGH_STAR - earlyClasses(choice.classes) * EARLY_CLASS,
            ofWeek: (choices, days) => -Math.min(ROUGHEST, DAY.normal * days + GAP_HOUR.normal * waitingHours(choices)),
            leastOfWeek: () => -ROUGHEST,
        });
    }
    return rough;
}

interface Costs {
    ofChoice: (choice: Choice) => number;
    /** What the choices cost together, on top of their own costs. */
    ofWeek: (choices: Choice[], days: number) => number;
    /** The least that any week can cost once it has this many days on campus. */
    leastOfWeek: (days: number) => number;
}

function search({courses, clashes, examClashes, size}: Problem, {ofChoice, ofWeek, leastOfWeek}: Costs): Choice[] | null {
    const ranked = courses.map((candidates) => candidates
        .map((candidate) => ({...candidate, cost: ofChoice(candidate.choice)}))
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
            const total = cost + ofWeek(choices, bitCount(days));
            if (total < lowest) {
                lowest = total;
                best = choices;
            }
            return;
        }
        for (const candidate of ranked[depth]) {
            const minimum = cost + candidate.cost + remaining[depth + 1];
            if (minimum + leastOfWeek(bitCount(days)) >= lowest || (++steps > MAX_STEPS && best)) {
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
            if (clashing || minimum + examCost + leastOfWeek(bitCount(nextDays)) >= lowest) {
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

function problemCost(choice: Choice): number {
    return (Number(choice.full) + Number(choice.restriction !== null) + Number(choice.missingLink)) * UNREGISTRABLE * PROBLEM;
}

function unmetCost(choice: Choice, {avoidEarly, dayOff, keepProfessors}: Preferences): number {
    const kept = keepProfessors?.[choice.course];
    return ((avoidEarly ? earlyClasses(choice.classes) : 0)
        + (dayOff === undefined ? 0 : choice.classes.filter(({day}) => day === dayOff).length * 40)
        + (kept !== undefined && kept !== choice.professor ? 20 : 0)) * PREFERENCE;
}

const moveCost = (choice: Choice, start: Choice[] | undefined) => start && !start.includes(choice) ? MOVE : 0;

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

/** Hours spent on campus in the long waits between classes, across the week. */
export function waitingHours(choices: Choice[]): number {
    const classes = choices.flatMap((choice) => choice.classes).filter(({onCampus}) => onCampus)
        .sort((a, b) => a.day - b.day || a.start - b.start);
    let minutes = 0;
    for (let i = 1; i < classes.length; i++) {
        const gap = classes[i].day === classes[i - 1].day ? classes[i].start - classes[i - 1].end : 0;
        minutes += gap > LONGEST_BREAK ? gap : 0;
    }
    return minutes / 60;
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
