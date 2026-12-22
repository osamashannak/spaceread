import type {DegreeCatalog} from "../../typed/degree.ts";
import type {ScheduleCatalogAPI} from "../../typed/schedule.ts";

/**
 * The class schedule cuts course names short, such as "Voluntary Src. of
 * Obligation", so this fills in the full ones from the degree catalog.
 */
export function withFullTitles(offered: ScheduleCatalogAPI, {courses}: DegreeCatalog): ScheduleCatalogAPI {
    return {...offered, courses: offered.courses.map((course) => ({...course, title: fullTitle(course.title, courses[course.tag]?.[0])}))};
}

/** Codes are sometimes reused, so the names must have a word in common. */
export function fullTitle(short: string, full = ""): string {
    const starts = (title: string) => (title.toLowerCase().match(/[a-z]{3,}/g) ?? []).map((word) => word.slice(0, 3));
    const known = new Set(starts(short));
    return starts(full).some((word) => known.has(word)) ? full : short;
}
