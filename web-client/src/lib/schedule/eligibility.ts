import type {ScheduleRestrictionAPI, ScheduleSectionAPI} from "../../typed/schedule.ts";

export type Campus = "female" | "male";
export type College =
    | "agriculture" | "business" | "computing" | "education" | "engineering"
    | "humanities" | "law" | "medicine" | "science";

type Year = 1 | 2 | 3 | 4;

/** Whatever isn't known only means fewer warnings. */
export interface Student {
    campus?: Campus;
    college?: College;
    /** Estimated from the courses a student passed. 4 also covers students who are about to graduate. */
    year?: Year;
}

/** The parts of a section that decide who can register. */
type Rules = Pick<ScheduleSectionAPI, "campus" | "restrictions">;

const CAMPUS_NAMES: Record<Campus, string> = {female: "Female_Campus", male: "Male_Campus"};

// Colleges have been renamed and merged, and rules still use the old codes.
const COLLEGE_CODES: Record<College, string[]> = {
    agriculture: ["AV", "FA", "AS"],
    business: ["BE"],
    computing: ["AI", "IT"],
    education: ["ED"],
    engineering: ["EN"],
    humanities: ["HS"],
    law: ["LW", "SL"],
    medicine: ["MD"],
    science: ["SC"],
};

// Rules use a different code per degree for the same year, so years are matched by name.
const YEAR_NAMES: Record<Year, string[]> = {
    1: ["First Year"],
    2: ["Second Year"],
    3: ["Third Year"],
    4: ["Fourth Year", "Expected to Grad."],
};

/**
 * Whose students a section is reserved for, or null when everyone can attend.
 * Co-education and most online sections are open to both.
 */
export function reservedCampus(section: Rules): Campus | null {
    for (const campus of ["female", "male"] as const) {
        const other = campus === "female" ? "male" : "female";
        if (section.campus === CAMPUS_NAMES[campus]) {
            return campus;
        }
        if ((section.restrictions ?? []).some((rule) =>
            rule.kind === "campus" && !permits(rule, (value) => value.name === CAMPUS_NAMES[other]))) {
            return campus;
        }
    }
    return null;
}

/**
 * What seems to stop a student from registering. This is only ever a warning:
 * colleges waive these rules, and some of them are out of date.
 */
export function likelyRestriction(section: Rules, student: Student): "college" | "year" | null {
    for (const rule of section.restrictions ?? []) {
        if (rule.kind === "college" && student.college) {
            const codes = COLLEGE_CODES[student.college];
            if (!permits(rule, (value) => codes.includes(value.code ?? ""))) {
                return "college";
            }
        }
        if (student.year && !permitsYear(rule, student.year)) {
            return "year";
        }
    }
    return null;
}

/**
 * Who a section's year rule lets in, such as "3rd year and up". The student's own
 * year is only an estimate, so this says what the rule is and lets them judge.
 */
export function describeYears({restrictions}: Pick<Rules, "restrictions">): string {
    const names = ["1st", "2nd", "3rd", "4th"];
    const open = ([1, 2, 3, 4] as const).filter((year) => (restrictions ?? []).every((rule) => permitsYear(rule, year)));
    return open.length && open.length === 5 - open[0]
        ? `${names[open[0] - 1]} year and up`
        : `${open.map((year) => names[year - 1]).join(" and ")} year only`;
}

/** A normal year is 30 credit hours or more. */
export function estimateYear(creditHours: number): Year {
    return Math.min(4, 1 + Math.floor(creditHours / 30)) as Year;
}

function permitsYear(rule: ScheduleRestrictionAPI, year: Year): boolean {
    return rule.kind !== "class_year" || permits(rule, (value) => YEAR_NAMES[year].includes(value.name));
}

function permits(rule: ScheduleRestrictionAPI, matches: (value: ScheduleRestrictionAPI["values"][number]) => boolean) {
    return rule.values.some(matches) === rule.allowed;
}

/**
 * UAEU's normal load is 12 to 19 credit hours. Students can be approved for
 * less or more, so this is a note and never a limit.
 */
export function creditLoadNote(creditHours: number): "below_normal" | "above_normal" | null {
    if (creditHours < 12) {
        return "below_normal";
    }
    return creditHours > 19 ? "above_normal" : null;
}
