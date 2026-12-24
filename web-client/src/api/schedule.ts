import type {DegreeCatalog} from "../typed/degree.ts";
import {CURRENT_CATALOG} from "../lib/schedule/catalogs.ts";
import type {ScheduleCatalogAPI, ScheduleSectionAPI} from "../typed/schedule.ts";
import {RESTRICTED_PROFESSOR_EMAILS} from "../lib/restricted_professors.ts";

const HOST = import.meta.env.VITE_COURSE_ENDPOINT;
// Seats change during registration, so sections are fetched again after this.
const SECTIONS_TTL_MS = 5 * 60 * 1000;

interface CachedCourse {
    sections: ScheduleSectionAPI[];
    expiresAt: number;
}

const sectionCache = new Map<string, CachedCourse>();

async function getJSON<T>(path: string): Promise<T | undefined> {
    try {
        const response = await fetch(HOST + path);
        return response.ok ? await response.json() as T : undefined;
    } catch {
        return undefined;
    }
}

let catalogCache: {loading: Promise<ScheduleCatalogAPI | null | undefined>; expiresAt: number} | undefined;

/** Lists the courses offered in the next term, or null when those aren't known yet. */
export const getScheduleCatalog = async (): Promise<ScheduleCatalogAPI | null | undefined> => {
    if (!catalogCache || catalogCache.expiresAt <= Date.now()) {
        catalogCache = {
            loading: fetch(`${HOST}/schedule/courses`)
                .then((response) => response.ok ? response.json() as Promise<ScheduleCatalogAPI> : response.status === 404 ? null : undefined)
                .catch(() => undefined),
            expiresAt: Date.now() + SECTIONS_TTL_MS,
        };
    }
    const {loading} = catalogCache;
    const catalog = await loading;
    if (!catalog && catalogCache?.loading === loading) {
        catalogCache = undefined;
    }
    return catalog;
}

/** Gets every section of the courses, and the ones that must be taken with them. */
export const getScheduleSections = async (term: string, courses: string[]): Promise<ScheduleSectionAPI[] | undefined> => {
    const key = (course: string) => `${term}:${course}`;
    const missing = courses.filter((course) => (sectionCache.get(key(course))?.expiresAt ?? 0) <= Date.now());

    if (missing.length) {
        const query = new URLSearchParams({term, courses: missing.join(",")});
        const response = await getJSON<{sections: ScheduleSectionAPI[]}>(`/schedule/sections?${query}`);
        if (!response) {
            return undefined;
        }
        const byCrn = new Map(response.sections.map((section) => [section.crn, hideRestrictedScores(section)]));
        for (const course of missing) {
            const own = Array.from(byCrn.values()).filter((section) => section.course_tag === course);
            const linked = own.flatMap((section) => (section.links ?? []).flat()).flatMap((crn) => byCrn.get(crn) ?? []);
            sectionCache.set(key(course), {
                sections: Array.from(new Set([...own, ...linked])),
                expiresAt: Date.now() + SECTIONS_TTL_MS,
            });
        }
    }

    return mergeSections(courses.flatMap((course) => sectionCache.get(key(course))?.sections ?? []));
}

/** The sections that are here already, or undefined when some still have to load. */
export const getLoadedSections = (term: string, courses: string[]): ScheduleSectionAPI[] | undefined => {
    const cached = courses.map((course) => sectionCache.get(`${term}:${course}`));
    return cached.every((course) => course && course.expiresAt > Date.now()) ? mergeSections(cached.flatMap((course) => course?.sections ?? [])) : undefined;
}

const mergeSections = (sections: ScheduleSectionAPI[]) => Array.from(new Map(sections.map((section) => [section.crn, section])).values());

const degreeCatalogs = new Map<number, Promise<DegreeCatalog>>();

/** Loads the degree requirements of a year, which are too large for the main bundle. */
export const getDegreeCatalog = async (year = CURRENT_CATALOG): Promise<DegreeCatalog | undefined> => {
    const loading = degreeCatalogs.get(year)
        ?? (year === CURRENT_CATALOG ? import("../generated/degrees.json") : import(`../generated/degrees-${year}.json`))
            .then((module) => module.default as unknown as DegreeCatalog);
    degreeCatalogs.set(year, loading);
    try {
        return await loading;
    } catch {
        degreeCatalogs.delete(year);
        return undefined;
    }
}

function hideRestrictedScores(section: ScheduleSectionAPI): ScheduleSectionAPI {
    return {
        ...section,
        instructors: section.instructors.map((instructor) =>
            instructor.professor_email && RESTRICTED_PROFESSOR_EMAILS.includes(instructor.professor_email.toLowerCase())
                ? {...instructor, score: null, review_count: 0}
                : instructor),
    };
}
