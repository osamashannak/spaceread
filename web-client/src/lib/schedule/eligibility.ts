import type {ScheduleRestrictionAPI, ScheduleSectionAPI} from "../../typed/schedule.ts";

export type Campus = "female" | "male";
export type College =
    | "agriculture" | "business" | "computing" | "education" | "engineering"
    | "humanities" | "law" | "medicine" | "science";

/** Everything is optional: a student who skips a question just gets fewer warnings. */
export interface Student {
    campus?: Campus;
    college?: College;
    /** Year of study by earned credit hours. 4 also covers students who are about to graduate. */
    year?: 1 | 2 | 3 | 4;
}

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
const YEAR_NAMES: Record<NonNullable<Student["year"]>, string[]> = {
    1: ["First Year"],
    2: ["Second Year"],
    3: ["Third Year"],
    4: ["Fourth Year", "Expected to Grad."],
};

/** The campus a section is reserved for, or null when both can attend. */
export function reservedCampus(section: ScheduleSectionAPI): Campus | null {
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
export function likelyRestriction(section: ScheduleSectionAPI, student: Student): "college" | "year" | null {
    for (const rule of section.restrictions ?? []) {
        if (rule.kind === "college" && student.college) {
            const codes = COLLEGE_CODES[student.college];
            if (!permits(rule, (value) => codes.includes(value.code ?? ""))) {
                return "college";
            }
        }
        if (rule.kind === "class_year" && student.year) {
            const names = YEAR_NAMES[student.year];
            if (!permits(rule, (value) => names.includes(value.name))) {
                return "year";
            }
        }
    }
    return null;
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
