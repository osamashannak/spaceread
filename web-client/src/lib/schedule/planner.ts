import type {ScheduleSectionAPI} from "../../typed/schedule.ts";
import {average, buildChoices, overlaps, type Choice, type UnavailableReason} from "./choices.ts";
import {describeYears, type Student} from "./eligibility.ts";
import {campusDays, compatible, countSchedules, earlyClasses, findBest, findRough, prepare, waitingHours, type Preferences} from "./search.ts";

export interface PlanRequest {
    /** Course tags, such as ACCT111. */
    courses: string[];
    /** Every section of those courses, and the sections linked to them. */
    sections: ScheduleSectionAPI[];
    student?: Student;
    preferences?: Preferences;
    /** Starts from a rough week, and only improves what the preferences ask for. */
    draft?: boolean;
}

export interface Plan {
    /** The best schedule, or null when the courses don't fit together. */
    schedule: Schedule | null;
    /** How many schedules work, up to MAX_COUNT. */
    total: number;
    /** Courses that were left out because the student can't take them this term. */
    unavailable: {course: string; reason: UnavailableReason}[];
    conflict: Conflict | null;
    /** The weekdays that can be kept free, worked out for drafts only. */
    daysOff: number[];
}

export interface Schedule {
    choices: Choice[];
    creditHours: number;
    /** Weekdays with a class on campus, where 0 is Sunday. */
    days: number[];
    /** Classes that start before 9 AM. */
    earlyStarts: number;
    /** Hours of long waits between classes on campus. */
    waiting: number;
    /** The average score of the professors with reviews. */
    averageScore: number | null;
    reviewedCourses: number;
    warnings: Warning[];
    unmetPreferences: UnmetPreference[];
    /** A choice to fall back on for each course, that fits with the rest. */
    backups: Record<string, Choice>;
}

export type Warning =
    | {type: "full" | "restricted_college" | "missing_link" | "no_time"; course: string}
    /** Who can register, such as "3rd year and up". */
    | {type: "restricted_year"; course: string; years: string}
    | {type: "exam_clash"; courses: [string, string]};

export type UnmetPreference =
    | {type: "early" | "day_off"}
    | {type: "professor"; course: string};

export interface Conflict {
    /** The smallest group of courses that can't be taken together. */
    courses: string[];
    /** The smallest sets of courses to drop so that the rest fit, best first. */
    fixes: {drop: string[]; total: number}[];
}

export const MAX_COUNT = 10_000;
const WEEKDAYS = [1, 2, 3, 4, 5];

export function planSchedule({courses, sections, student = {}, preferences = {}, draft = false}: PlanRequest): Plan {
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
        return {schedule: null, total: 0, unavailable, conflict: null, daysOff: []};
    }

    const problem = prepare(available);
    const start = draft ? findRough(problem, available.map(([{course}]) => course)) ?? undefined : undefined;
    const best = findBest(problem, preferences, start);
    if (!best) {
        return {schedule: null, total: 0, unavailable, conflict: explainConflict(available), daysOff: []};
    }
    return {
        schedule: describe(best, available, preferences),
        total: countSchedules(problem, MAX_COUNT),
        unavailable,
        conflict: null,
        daysOff: draft ? WEEKDAYS.filter((dayOff) => isFree(findBest(problem, {...preferences, dayOff}, start) ?? [], dayOff)) : [],
    };
}

const isFree = (choices: Choice[], dayOff: number) => choices.every(({classes}) => classes.every(({day}) => day !== dayOff));

function describe(choices: Choice[], available: Choice[][], preferences: Preferences): Schedule {
    const ordered = [...choices].sort((a, b) => a.course.localeCompare(b.course));
    const classes = ordered.flatMap((choice) => choice.classes);
    const days = weekdays(campusDays(classes));
    const reviewed = ordered.flatMap(({score}) => score === null ? [] : [score]);

    const warnings: Warning[] = [];
    const unmetPreferences: UnmetPreference[] = [];
    const backups: Schedule["backups"] = {};
    for (const [i, choice] of ordered.entries()) {
        const {course} = choice;
        if (choice.full) {
            warnings.push({type: "full", course});
        }
        if (choice.restriction === "college") {
            warnings.push({type: "restricted_college", course});
        }
        if (choice.restriction === "year") {
            const restrictions = choice.sections.flatMap((section) => section.restrictions ?? []);
            warnings.push({type: "restricted_year", course, years: describeYears({restrictions})});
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
    if (preferences.avoidEarly && earlyClasses(classes)) {
        unmetPreferences.push({type: "early"});
    }
    if (preferences.dayOff !== undefined && classes.some(({day}) => day === preferences.dayOff)) {
        unmetPreferences.push({type: "day_off"});
    }

    return {
        choices: ordered,
        creditHours: ordered.reduce((sum, choice) => sum + choice.creditHours, 0),
        days,
        earlyStarts: earlyClasses(classes),
        waiting: waitingHours(ordered),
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

function weekdays(bits: number): number[] {
    return [0, 1, 2, 3, 4, 5, 6].filter((day) => bits & 1 << day);
}
