import type {ScheduleCatalogAPI} from "../../typed/schedule.ts";
import type {Degree, DegreeCatalog, Minor} from "../../typed/degree.ts";

/** The catalog on UAEU's website. Earlier ones come from scripts/sync-old-degrees.mjs. */
export const CURRENT_CATALOG = 2026;
export const CATALOG_YEARS = [CURRENT_CATALOG, 2025, 2024, 2023, 2022, 2021];

/** Such as "2024–25", which is for students who started in fall 2024 or spring 2025. */
export const describeCatalog = (year: number) => `${year}–${(year + 1) % 100}`;

/**
 * Courses that UAEU dropped without a replacement, so nobody needs them anymore,
 * whatever their catalog or another course's prerequisites say. This is only the
 * Fourth Industrial Revolution, which was in every plan until 2024.
 */
export const REMOVED_COURSES: ReadonlySet<string> = new Set(["GEIT112"]);

// Courses that others took the place of, where the name alone doesn't say so.
const REPLACED: Record<string, string> = {
    HSS105: "GEEM110", GEEM105: "GEEM110", GE105: "GEEM110",
    // Every college had its own first English course.
    ESPU1014: "GEAE101", ESPU102: "GEAE101", ESPU103: "GEAE101", ESPU104: "GEAE101", ESPU106: "GEAE101", ESPU107: "GEAE101", ESPU1081: "GEAE101",
    GEAE103: "GEAE101", GEAE104: "GEAE101", GEAE106: "GEAE101", GEAE107: "GEAE101",
    ESPU1052: "GEAE102",
    // The same names, but some current plans still list both.
    HSR120: "HIS105", HSR130: "LNG105",
    // Only in prerequisites, which every year has.
    PUBL310: "PUBL311",
};

// Majors that got another name.
const RENAMED = [
    ["bachelor-of-science-in-information-security", "bachelor-of-science-in-cybersecurity"],
    ["bachelor-of-science-in-computer-engineering", "bachelor-of-science-in-computer-and-artificial-intelligence-engineering"],
    ["bachelor-of-education-in-early-childhood-education", "bachelor-of-education-in-early-childhood"],
    ["bachelor-of-business-administration-in-human-resources", "bachelor-of-business-administration-in-human-resources-management-and-development"],
    ["bachelor-of-business-administration-in-supply-chain-management", "bachelor-of-business-administration-in-supply-chain-management-and-logistics"],
];

/** The same major in another catalog, when it has it. */
export function findDegree(id: string | null, {degrees}: DegreeCatalog): Degree | undefined {
    const names = RENAMED.find((options) => options.includes(id ?? "")) ?? [id];
    return degrees.find((degree) => degree.id === id) ?? degrees.find((degree) => names.includes(degree.id));
}

const nameOf = ([title, creditHours]: [string, number]) =>
    `${title.toLowerCase().replace(/&/g, "and").replace(/[^a-z0-9]/g, "")} ${creditHours}`;

/**
 * Some courses of an earlier catalog are now taught under another code, so this
 * replaces it when exactly one current course has the same name. What's left
 * has no known replacement. Classes ask for old codes too, even in the current
 * catalog, so their prerequisites are updated as well.
 */
export function updateCodes(earlier: DegreeCatalog, current: DegreeCatalog, offered: ScheduleCatalogAPI): {degrees: DegreeCatalog, offered: ScheduleCatalogAPI} {
    const taught = new Set(offered.courses.map(({tag}) => tag));
    const byName = new Map<string, string[]>();
    for (const [tag, course] of Object.entries(current.courses)) {
        byName.set(nameOf(course), [...byName.get(nameOf(course)) ?? [], tag]);
    }

    const codes = new Map(Object.entries(REPLACED).filter(([tag]) => !taught.has(tag)));
    const retired: string[] = [];
    for (const [tag, course] of Object.entries(earlier.courses)) {
        if (current.courses[tag] || taught.has(tag) || codes.has(tag)) {
            continue;
        }
        const matches = byName.get(nameOf(course)) ?? [];
        if (matches.length === 1) {
            codes.set(tag, matches[0]);
        } else {
            retired.push(tag);
        }
    }

    // Students know a course by its old name, unless several became the same one.
    const courses: DegreeCatalog["courses"] = {};
    for (const [tag, course] of Object.entries(earlier.courses)) {
        const code = codes.get(tag) ?? tag;
        courses[code] = courses[code] && courses[code][0] !== course[0] ? current.courses[code] ?? course : course;
    }

    const updateGroups = <T extends Minor>(degree: T): T => ({
        ...degree,
        groups: degree.groups.map((group) => ({...group, blocks: group.blocks.map((block) => ({...block, courses: update(block.courses)}))})),
    });
    const update = (tags: string[]) => Array.from(new Set(tags.map((tag) => codes.get(tag) ?? tag)));
    return {
        degrees: {
            courses,
            degrees: earlier.degrees.map((degree) => ({
                ...updateGroups(degree),
                ...(degree.either && {either: degree.either.map(update)}),
            })),
            ...(earlier.minors && {minors: earlier.minors.map(updateGroups)}),
            retired,
        },
        offered: {
            ...offered,
            courses: offered.courses.map((course) => ({
                ...course,
                ...(course.prerequisites && {prerequisites: course.prerequisites.replace(/\w+/g, (tag) => codes.get(tag) ?? tag)}),
            })),
        },
    };
}

// UAEU's required lists sometimes include a few alternatives, such as either of
// two science courses, so they add up to slightly more than the hours needed.
export const MOSTLY_REQUIRED = 0.75;

// Some colleges call it training. Practicums are classes with a time and a place.
const INTERNSHIP = /\binternship\b|^(industrial|professional practical|internal|external) (training|trng)\b|^training \d\b/i;

/** Students arrange internships with their college, so they aren't part of planning a week. */
export function withoutInternships(catalog: DegreeCatalog, current: DegreeCatalog, offered: ScheduleCatalogAPI): {degrees: DegreeCatalog, offered: ScheduleCatalogAPI} {
    const names = [current, catalog].flatMap(({courses}) => Object.entries(courses).map(([tag, [title]]) => [tag, title]));
    const internships = new Set([...names, ...offered.courses.map(({tag, title}) => [tag, title])]
        .filter(([, title]) => INTERNSHIP.test(title)).map(([tag]) => tag));
    const hoursOf = (tags: string[]) => tags.reduce((sum, tag) => sum + (catalog.courses[tag]?.[1] ?? 0), 0);

    const remove = <T extends Minor>(degree: T): T => ({
        ...degree,
        groups: degree.groups.map((group) => {
            const blocks = group.blocks.map((block) => {
                const courses = block.courses.filter((tag) => !internships.has(tag));
                if (courses.length === block.courses.length) {
                    return block;
                }
                const required = block.hours >= hoursOf(block.courses) * MOSTLY_REQUIRED;
                const removed = hoursOf(block.courses) - hoursOf(courses);
                // Nothing else is needed from a list that the internship completes.
                return removed >= block.hours ? {...block, courses: [], hours: 0}
                    : {...block, courses, hours: required ? block.hours - removed : Math.min(block.hours, hoursOf(courses))};
            });
            const removed = group.blocks.reduce((sum, {hours}, i) => sum + hours - blocks[i].hours, 0);
            return {
                ...group,
                ...(group.hours !== undefined && {hours: Math.max(0, group.hours - removed)}),
                blocks: blocks.filter((block, i) => block.courses.length || !group.blocks[i].courses.length),
            };
        }).filter(({blocks}) => blocks.length),
    });
    return {
        degrees: {...catalog, degrees: catalog.degrees.map(remove), ...(catalog.minors && {minors: catalog.minors.map(remove)})},
        offered: {
            ...offered,
            courses: offered.courses.filter(({tag}) => !internships.has(tag)).map((course) => ({
                ...course,
                ...(course.prerequisites && {prerequisites: course.prerequisites.replace(/\w+/g, (tag) => internships.has(tag) ? "?" : tag)}),
            })),
        },
    };
}
