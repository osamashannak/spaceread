import type {Degree, DegreeBlock, DegreeCatalog} from "../../typed/degree.ts";
import {MOSTLY_REQUIRED} from "./catalogs.ts";

/** Nearly every course at UAEU is this size. */
export const USUAL_HOURS = 3;

// Parts of a degree that name no courses. The longest are twelve free electives.
const PARTS = [{title: "Free electives", code: "FREE", name: "Free elective"}, {title: "Minor", code: "MINOR", name: "Minor course"}];
const LETTERS = Array.from("ABCDEFGHIJKL");

/** Stands for the courses of a part that names none, so a student can tick how many they've finished. */
export function placeholdersOf({title, hours, courses}: DegreeBlock): string[] {
    const part = courses.length ? undefined : PARTS.find((other) => other.title === title);
    return part ? LETTERS.slice(0, Math.ceil(hours / USUAL_HOURS)).map((letter) => `${part.code}_${letter}`) : [];
}

export const isPlaceholder = (tag: string) => tag.includes("_");

/** Names the placeholders like any other course. */
export const withPlaceholders = (catalog: DegreeCatalog): DegreeCatalog => ({
    ...catalog,
    courses: {
        ...catalog.courses,
        ...Object.fromEntries(PARTS.flatMap(({code, name}) => LETTERS.map((letter, i) => [`${code}_${letter}`, [`${name} ${i + 1}`, USUAL_HOURS]]))),
    },
});

/**
 * Courses that suit any student as a free elective, which can come from every
 * college: what other degrees let their students choose from for general
 * education, starting with the most common. The student's own subjects are left
 * out, since an introduction to those is behind them.
 */
export function electivesFor(degree: Degree, {degrees}: DegreeCatalog): string[] {
    const subjectOf = (tag: string) => tag.replace(/\d.*/, "");
    const own = new Set(degree.groups.filter(({title}) => title !== "General Education").flatMap(({blocks}) => blocks.flatMap(({courses}) => courses.map(subjectOf))));
    const uses = new Map<string, number>();
    for (const {title, blocks} of degrees.flatMap(({groups}) => groups)) {
        for (const {hours, courses} of title === "General Education" ? blocks : []) {
            if (hours < courses.length * USUAL_HOURS * MOSTLY_REQUIRED) {
                courses.forEach((tag) => uses.set(tag, (uses.get(tag) ?? 0) + 1));
            }
        }
    }
    return Array.from(uses).filter(([tag]) => !own.has(subjectOf(tag))).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([tag]) => tag);
}
