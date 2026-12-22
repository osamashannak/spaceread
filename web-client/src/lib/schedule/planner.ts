import type {ScheduleSectionAPI} from "../../typed/schedule.ts";
import {average, buildChoices, overlaps, type Choice, type UnavailableReason} from "./choices.ts";
import type {Student} from "./eligibility.ts";
import {
    campusDays, campusGaps, COMFORTABLE_GAP, compatible, countSchedules, earlyClasses, findBest, isAsUsable, prepare,
    type Found, type Goal, type Preferences,
} from "./search.ts";

export interface PlanRequest {
    /** Course tags, such as ACCT111. */
    courses: string[];
    /** Every section of those courses, and the sections linked to them. */
    sections: ScheduleSectionAPI[];
    student?: Student;
    preferences?: Preferences;
}

export interface Plan {
    /** The best schedules, starting with the one to recommend. Empty when the courses don't fit together. */
    schedules: Schedule[];
    /** How many schedules work, up to MAX_COUNT. */
    total: number;
    /** Courses that were left out because the student can't take them this term. */
    unavailable: {course: string; reason: UnavailableReason}[];
    conflict: Conflict | null;
}

export interface Schedule {
    /** What this schedule is best at. Empty for another good option. */
    goals: Goal[];
    choices: Choice[];
    creditHours: number;
    /** Weekdays with a class on campus, where 0 is Sunday. */
    days: number[];
    earlyClasses: number;
    /** The longest wait between two classes on campus, in minutes. */
    longestGap: number;
    /** The average score of the professors with reviews. */
    averageScore: number | null;
    reviewedCourses: number;
    warnings: Warning[];
    unmetPreferences: UnmetPreference[];
    /** A choice to fall back on for each course, that fits with the rest. */
    backups: Record<string, Choice>;
}

export type Warning =
    | {type: "full" | "restricted_college" | "restricted_year" | "missing_link" | "no_time"; course: string}
    | {type: "exam_clash"; courses: [string, string]};

export type UnmetPreference =
    | {type: "early" | "day_off" | "gaps"}
    | {type: "professor"; course: string};

export interface Conflict {
    /** The smallest group of courses that can't be taken together. */
    courses: string[];
    /** The smallest sets of courses to drop so that the rest fit, best first. */
    fixes: {drop: string[]; total: number}[];
}

export const MAX_COUNT = 10_000;
const SCHEDULES_SHOWN = 3;
// Looks further than what is shown, because runners-up often have the same class times.
const RUNNERS_UP = 20;
// Below this, a better average isn't worth offering as a different schedule.
const NOTICEABLE_SCORE = 0.1;

export function planSchedules({courses, sections, student = {}, preferences = {}}: PlanRequest): Plan {
    const sectionsByCrn = new Map(sections.map((section) => [section.crn, section]));
    const unavailable: Plan["unavailable"] = [];
    const available: Choice[][] = [];
    for (const course of new Set(courses)) {
        const choices = buildChoices(course, sectionsByCrn, student);
        if (Array.isArray(choices)) {
            available.push(choices);
        } else {
            unavailable.push({course, reason: choices});
        }
    }
    if (!available.length) {
        return {schedules: [], total: 0, unavailable, conflict: null};
    }

    const problem = prepare(available);
    const total = countSchedules(problem, MAX_COUNT);
    if (total === 0) {
        return {schedules: [], total, unavailable, conflict: explainConflict(available)};
    }

    const picks = pickSchedules(
        findBest(problem, "best_overall", preferences, RUNNERS_UP),
        findBest(problem, "fewest_days", preferences, 1)[0].choices,
        findBest(problem, "best_professors", preferences, 1)[0].choices,
    );
    const schedules = picks.map(({goals, choices}) => describe(goals, choices, available, preferences));
    return {schedules, total, unavailable, conflict: null};
}

/** Combines the winners, so a schedule that wins twice is only shown once. */
function pickSchedules(overall: Found[], fewestDays: Choice[], bestProfessors: Choice[]) {
    const best = overall[0].choices;
    const picks: {goals: Goal[]; choices: Choice[]}[] = [{goals: ["best_overall"], choices: best}];
    const add = (goal: Goal, choices: Choice[], better: boolean) => {
        const same = picks.find((pick) => !better || sameChoices(pick.choices, choices));
        if (same) {
            same.goals.push(goal);
        } else {
            picks.push({goals: [goal], choices});
        }
    };
    add("fewest_days", fewestDays, dayCount(fewestDays) < dayCount(best));
    if (bestProfessors.some(({score}) => score !== null)) {
        add("best_professors", bestProfessors, fairAverage(bestProfessors) - fairAverage(best) >= NOTICEABLE_SCORE);
    }
    // Fill up with other class times, as long as they are just as usable.
    for (const found of overall) {
        if (picks.length < SCHEDULES_SHOWN && isAsUsable(found, overall[0])
            && !picks.some((pick) => timetable(pick.choices) === timetable(found.choices))) {
            picks.push({goals: [], choices: found.choices});
        }
    }
    return picks;
}

function describe(goals: Goal[], choices: Choice[], available: Choice[][], preferences: Preferences): Schedule {
    const ordered = [...choices].sort((a, b) => a.course.localeCompare(b.course));
    const classes = ordered.flatMap((choice) => choice.classes);
    const days = weekdays(campusDays(classes));
    const gaps = campusGaps(ordered);
    const reviewed = ordered.flatMap(({score}) => score === null ? [] : [score]);
    const early = earlyClasses(classes);
    const longestGap = Math.max(0, ...gaps);

    const warnings: Warning[] = [];
    const unmetPreferences: UnmetPreference[] = [];
    const backups: Schedule["backups"] = {};
    for (const [i, choice] of ordered.entries()) {
        const {course} = choice;
        if (choice.full) {
            warnings.push({type: "full", course});
        }
        if (choice.restriction) {
            warnings.push({type: choice.restriction === "college" ? "restricted_college" : "restricted_year", course});
        }
        if (choice.missingLink) {
            warnings.push({type: "missing_link", course});
        }
        if (!choice.classes.length) {
            warnings.push({type: "no_time", course});
        }
        for (const other of ordered.slice(i + 1)) {
            if (overlaps(choice.exams, other.exams)) {
                warnings.push({type: "exam_clash", courses: [course, other.course]});
            }
        }
        const kept = preferences.keepProfessors?.[course];
        if (kept !== undefined && kept !== choice.professor) {
            unmetPreferences.push({type: "professor", course});
        }
        const backup = findBackup(choice, ordered, available);
        if (backup) {
            backups[course] = backup;
        }
    }
    if (preferences.avoidEarly && early) {
        unmetPreferences.push({type: "early"});
    }
    if (preferences.dayOff !== undefined && classes.some(({day}) => day === preferences.dayOff)) {
        unmetPreferences.push({type: "day_off"});
    }
    if (preferences.shortGaps && longestGap > COMFORTABLE_GAP) {
        unmetPreferences.push({type: "gaps"});
    }

    return {
        goals,
        choices: ordered,
        creditHours: ordered.reduce((sum, choice) => sum + choice.creditHours, 0),
        days,
        earlyClasses: early,
        longestGap,
        averageScore: average(reviewed),
        reviewedCourses: reviewed.length,
        warnings,
        unmetPreferences,
        backups,
    };
}

function findBackup(choice: Choice, schedule: Choice[], available: Choice[][]): Choice | undefined {
    const others = schedule.filter((other) => other !== choice);
    return available
        .flat()
        .filter((option) => option.course === choice.course && option.main.crn !== choice.main.crn
            && !option.full && !option.restriction && !option.missingLink
            && others.every((other) => compatible(option, other)))
        .sort((a, b) => b.fairScore - a.fairScore)[0];
}

/**
 * Finds what stops the courses from fitting and the least a student can drop.
 * Course lists are short, so every combination can be tried.
 */
function explainConflict(available: Choice[][]): Conflict {
    const fits = (courses: Choice[][], limit = 1) => countSchedules(prepare(courses), limit);

    let core = available;
    for (const course of available) {
        const without = core.filter((other) => other !== course);
        if (fits(without) === 0) {
            core = without;
        }
    }

    const fixes: Conflict["fixes"] = [];
    for (let size = 1; size < available.length && !fixes.length; size++) {
        for (const drop of combinations(available, size)) {
            const total = fits(available.filter((course) => !drop.includes(course)), MAX_COUNT);
            if (total > 0) {
                fixes.push({drop: drop.map((course) => course[0].course), total});
            }
        }
    }
    return {courses: core.map((course) => course[0].course), fixes: fixes.sort((a, b) => b.total - a.total)};
}

function combinations<T>(items: T[], size: number): T[][] {
    if (size === 0) {
        return [[]];
    }
    return items.flatMap((item, i) => combinations(items.slice(i + 1), size - 1).map((rest) => [item, ...rest]));
}

function sameChoices(a: Choice[], b: Choice[]): boolean {
    return a.every((choice) => b.includes(choice));
}

function timetable(choices: Choice[]): string {
    const times = choices.flatMap((choice) => choice.classes.map(({day, start, end}) => [choice.course, day, start, end].join(" ")));
    return times.sort().join();
}

function weekdays(bits: number): number[] {
    return [0, 1, 2, 3, 4, 5, 6].filter((day) => bits & 1 << day);
}

function dayCount(choices: Choice[]): number {
    return weekdays(campusDays(choices.flatMap((choice) => choice.classes))).length;
}

function fairAverage(choices: Choice[]): number {
    return average(choices.map((choice) => choice.fairScore)) ?? 0;
}
