import type {Degree, DegreeCatalog} from "../../typed/degree.ts";
import type {ScheduleCatalogAPI, ScheduleCourseAPI} from "../../typed/schedule.ts";
import {describeYears, likelyRestriction, reservedCampus, type Student} from "./eligibility.ts";
import {corequisitesOf, missingPrerequisites} from "./prerequisites.ts";

export interface OfferedCourse {
    tag: string;
    title: string;
    creditHours: number;
    open: boolean;
    restriction: "college" | "year" | null;
    /** Who can take it when there is a year restriction, such as "3rd year and up". */
    years?: string;
    /** The list it belongs to when a section combines several, such as "Humanities". */
    list?: string;
    /** What the student hasn't passed yet. In each list, any one course is enough. */
    missing: string[][];
    /** Courses to take in the same semester, such as the lecture of a lab. */
    together: string[];
    /** Courses that count instead of this one, when the degree only needs one of them. */
    either: string[];
}

export interface NeedSection {
    kind: "required" | "general" | "choice" | "track" | "free";
    title: string;
    /** Credit hours still needed from this list. */
    hoursLeft: number;
    /** True when every course in the list is needed, apart from a few alternatives. */
    all: boolean;
    courses: OfferedCourse[];
    /** Courses that still count but aren't offered this term on the student's campus. */
    notOffered: string[];
}

export interface NeedsRequest {
    degree: Degree;
    catalog: DegreeCatalog;
    offered: ScheduleCatalogAPI;
    student: Student;
    /** Null when the student skipped the question, so nothing can be said about prerequisites. */
    passed: ReadonlySet<string> | null;
}

// UAEU's required lists sometimes include a few alternatives, such as either of
// two science courses, so they add up to slightly more than the hours needed.
const MOSTLY_REQUIRED = 0.75;

const ORDER: NeedSection["kind"][] = ["required", "general", "choice", "track", "free"];

/** Lists what a student still needs for their degree, limited to what they can take this term. */
export function remainingNeeds({degree, catalog, offered, student, passed}: NeedsRequest): NeedSection[] {
    const offeredByTag = new Map(offered.courses.map((course) => [course.tag, course]));
    const done = passed ?? new Set<string>();
    const listed = new Set<string>();
    const sections = new Map<string, NeedSection>();
    const hoursOf = (tag: string) => catalog.courses[tag]?.[1] ?? 0;

    const groups = degree.groups.map((group) => {
        const blocks = group.blocks.map((block) => {
            const earned = block.courses.filter((tag) => done.has(tag)).reduce((sum, tag) => sum + hoursOf(tag), 0);
            const total = block.courses.reduce((sum, tag) => sum + hoursOf(tag), 0);
            return {...block, left: Math.max(0, block.hours - earned), all: block.courses.length > 0 && block.hours >= total * MOSTLY_REQUIRED};
        });
        // Several lists can share fewer hours than they add up to.
        const left = blocks.reduce((sum, block) => sum + block.left, 0);
        const shared = group.hours !== undefined;
        const earned = blocks.reduce((sum, block) => sum + block.hours - block.left, 0);
        return {...group, blocks, shared, left: shared ? Math.max(0, group.hours! - earned) : left};
    });

    for (const group of groups) {
        const general = group.title === "General Education";
        for (const block of group.left > 0 ? group.blocks : []) {
            if (block.left === 0) {
                continue;
            }
            const free = block.courses.length === 0;
            const all = block.all && !group.shared;
            const kind = free ? "free" : group.track ? "track" : general ? "general" : all ? "required" : "choice";
            const title = free ? "Free electives"
                : kind === "required" ? "For your major"
                    : kind === "general" ? (all ? "General education" : "General education choices")
                        : [group.title, group.shared ? "" : block.title].filter(Boolean).join(": ");
            let section = sections.get(title);
            if (!section) {
                section = {kind, title, hoursLeft: 0, all, courses: [], notOffered: []};
                sections.set(title, section);
            }
            section.hoursLeft = group.shared ? group.left : section.hoursLeft + block.left;
            for (const tag of block.courses) {
                const either = (degree.either ?? []).filter((options) => options.includes(tag)).flat().filter((other) => other !== tag);
                // The first list that needs a course is the one to show it in.
                if (done.has(tag) || listed.has(tag) || either.some((other) => done.has(other))) {
                    continue;
                }
                listed.add(tag);
                const course = offeredByTag.get(tag);
                const available = course && describeOffered(course, offered, student, passed);
                if (available) {
                    section.courses.push({...available, either, ...(group.shared && block.title && {list: block.title})});
                } else {
                    section.notOffered.push(tag);
                }
            }
        }
    }

    const result = Array.from(sections.values());
    result.forEach(({courses}) => courses.sort(compareCourses));
    return result.sort((a, b) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind));
}

/** What a course means for a student, or null when it isn't offered on their campus. */
export function describeOffered(
    course: ScheduleCourseAPI,
    offered: ScheduleCatalogAPI,
    student: Student,
    passed: ReadonlySet<string> | null,
): OfferedCourse | null {
    const options = optionsFor(course, offered, student);
    if (!options.length) {
        return null;
    }
    const allowed = options.filter(({restriction}) => !restriction);
    const restriction = allowed.length ? null : options[0].restriction;
    return {
        tag: course.tag,
        title: course.title,
        creditHours: course.credit_hours,
        open: (allowed.length ? allowed : options).some(({open}) => open),
        restriction,
        years: restriction === "year" ? describeYears(options[0].section) : undefined,
        ...describeRequirements(course, offered, student, passed),
        either: [],
    };
}

const optionsFor = (course: ScheduleCourseAPI, offered: ScheduleCatalogAPI, student: Student) => course.options
    .map(({campus, open, rules}) => {
        const section = {campus, restrictions: offered.rules[rules] ?? []};
        return {open, section, campus: reservedCampus(section), restriction: likelyRestriction(section, student)};
    })
    .filter(({campus}) => !campus || !student.campus || campus === student.campus);

/** Looks at the course and everything that has to be taken with it as one, since they need each other. */
function describeRequirements(
    course: ScheduleCourseAPI,
    offered: ScheduleCatalogAPI,
    student: Student,
    passed: ReadonlySet<string> | null,
): Pick<OfferedCourse, "missing" | "together"> {
    const done = passed ?? new Set<string>();
    const group = new Map<string, ScheduleCourseAPI | undefined>([[course.tag, course]]);
    for (const [tag, member] of group) {
        for (const other of member ? corequisitesOf(tag, member, done) : []) {
            if (!group.has(other)) {
                group.set(other, offered.courses.find((candidate) => candidate.tag === other));
            }
        }
    }
    const together = Array.from(group.keys()).slice(1);
    if (!passed) {
        return {missing: [], together};
    }
    const missing = Array.from(group).flatMap(([tag, member]) => member && optionsFor(member, offered, student).length
        ? missingPrerequisites(member.prerequisites, new Set([...passed, ...group.keys()])) : [[tag]]);
    return {missing: missing.filter((options, i) => missing.findIndex((other) => other.join() === options.join()) === i), together};
}

/** Courses the student can register in now come first, then the earliest in the degree. */
export function compareCourses(a: OfferedCourse, b: OfferedCourse): number {
    const rank = (course: OfferedCourse) =>
        Number(course.restriction !== null) * 4 + Number(course.missing.length > 0) * 2 + Number(!course.open);
    return rank(a) - rank(b) || courseLevel(a.tag) - courseLevel(b.tag) || a.tag.localeCompare(b.tag);
}

/** The year a course is normally taken in, from the first digit of its number. */
export function courseLevel(tag: string): number {
    return Number(tag.match(/\d/)?.[0] ?? 0);
}

/**
 * Orders the courses to suggest: two for the major, then one for general
 * education, and so on. Courses more than a level above what the student has
 * passed come last, and concentrations are left for the student to pick from.
 */
export function suggestionOrder(needs: NeedSection[], passed: ReadonlySet<string> | null): OfferedCourse[] {
    const ready = (kind: NeedSection["kind"]) => needs
        .filter((section) => section.kind === kind)
        .flatMap((section) => {
            const lists = new Set<string>();
            const counted = new Set<string>();
            let hoursLeft = section.hoursLeft;
            return section.courses.filter((course) => {
                if (!course.open || course.restriction || course.missing.length || !course.creditHours
                    || SPECIAL.test(course.title) || hoursLeft <= 0 || (course.list && lists.has(course.list))) {
                    return false;
                }
                if (!course.either.some((other) => counted.has(other))) {
                    hoursLeft -= course.creditHours;
                }
                counted.add(course.tag);
                lists.add(course.list ?? "");
                return true;
            });
        })
        .sort((a, b) => courseLevel(a.tag) - courseLevel(b.tag));

    const major = [...ready("required"), ...ready("choice")];
    const general = ready("general");
    const order: OfferedCourse[] = [];
    while (major.length || general.length) {
        order.push(...major.splice(0, 2), ...general.splice(0, 1));
    }
    const nextLevel = 1 + Math.max(0, ...Array.from(passed ?? [], courseLevel));
    const tooEarly = (course: OfferedCourse) => passed !== null && courseLevel(course.tag) > nextLevel;
    const sorted = [...order.filter((course) => !tooEarly(course)), ...order.filter(tooEarly)];

    // A lab comes right after its lecture, or not at all.
    const byTag = new Map(sorted.map((course) => [course.tag, course]));
    const ordered = new Set<OfferedCourse>();
    let waiting: OfferedCourse[] = [];
    const add = (course: OfferedCourse) => {
        const pending = course.together.map((tag) => byTag.get(tag)).filter((other) => !other || !ordered.has(other));
        if (!pending.every((other) => other && needEachOther(course, other))) {
            return false;
        }
        [course, ...pending].forEach((next) => ordered.add(next!));
        return true;
    };
    for (const course of sorted) {
        if (ordered.has(course)) {
            continue;
        }
        if (!add(course)) {
            waiting.push(course);
            continue;
        }
        for (let left = -1; left !== waiting.length;) {
            left = waiting.length;
            waiting = waiting.filter((lab) => !ordered.has(lab) && !add(lab));
        }
    }
    return Array.from(ordered);
}

/** Whether neither can be taken without the other, unlike a lab that only needs its lecture. */
export const needEachOther = (a: Pick<OfferedCourse, "tag" | "together">, b: Pick<OfferedCourse, "tag" | "together">) =>
    a.together.includes(b.tag) && b.together.includes(a.tag);

// Students arrange these with their department, and some take a whole semester.
const SPECIAL = /internship|training|practicum|field experience|project|thesis|capstone|independent study/i;
