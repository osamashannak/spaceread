import type {Degree, DegreeCatalog} from "../../typed/degree.ts";
import type {ScheduleCatalogAPI, ScheduleCourseAPI} from "../../typed/schedule.ts";
import {describeYears, likelyRestriction, reservedCampus, type Student} from "./eligibility.ts";
import {COREQUISITES, missingPrerequisites, requiredLabs} from "./prerequisites.ts";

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
    /** Lectures to take in the same semester, unless they were passed before. */
    together: string[];
    /** For a lecture, the labs it can't be taken without. */
    labs: string[];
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
                // The first list that needs a course is the one to show it in.
                if (done.has(tag) || listed.has(tag)) {
                    continue;
                }
                listed.add(tag);
                const course = offeredByTag.get(tag);
                const available = course && describeOffered(course, offered, student, passed);
                if (available) {
                    section.courses.push(group.shared && block.title ? {...available, list: block.title} : available);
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
    const options = course.options
        .map(({campus, open, rules}) => {
            const section = {campus, restrictions: offered.rules[rules] ?? []};
            return {open, section, campus: reservedCampus(section), restriction: likelyRestriction(section, student)};
        })
        .filter(({campus}) => !campus || !student.campus || campus === student.campus);
    if (!options.length) {
        return null;
    }
    const {missing, together, labs} = describeRequirements(course, offered, student, passed);
    const allowed = options.filter(({restriction}) => !restriction);
    const restriction = allowed.length ? null : options[0].restriction;
    return {
        tag: course.tag,
        title: course.title,
        creditHours: course.credit_hours,
        open: (allowed.length ? allowed : options).some(({open}) => open),
        restriction,
        years: restriction === "year" ? describeYears(options[0].section) : undefined,
        missing,
        together,
        labs,
    };
}

function describeRequirements(
    {tag, prerequisites}: ScheduleCourseAPI,
    offered: ScheduleCatalogAPI,
    student: Student,
    passed: ReadonlySet<string> | null,
): Pick<OfferedCourse, "missing" | "together" | "labs"> {
    const lectures = (COREQUISITES[tag] ?? []).filter((lecture) => !passed?.has(lecture));
    const labs = requiredLabs(tag, prerequisites).filter((lab) => !passed?.has(lab));
    if (!passed) {
        return {missing: [], together: lectures, labs};
    }
    // Another course can count instead of the lecture.
    if (prerequisites && lectures.some((lecture) => prerequisites.includes(lecture)) && !missingPrerequisites(prerequisites, passed).length) {
        return {missing: [], together: [], labs};
    }
    const missing = missingPrerequisites(prerequisites, new Set([...passed, ...lectures, ...labs]));
    const together: string[] = [];
    for (const lecture of lectures) {
        const course = offered.courses.find((other) => other.tag === lecture);
        const described = course && describeOffered(course, offered, student, passed);
        if (!described) {
            missing.push([lecture]);
        } else if (described.missing.length) {
            // They can only be taken together once the lecture can be taken.
            missing.push(...described.missing.filter((options) => !missing.some((other) => other.join() === options.join())));
        } else {
            together.push(lecture);
        }
    }
    return {missing, together, labs};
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
            let hoursLeft = section.hoursLeft;
            return section.courses.filter((course) => {
                if (!course.open || course.restriction || course.missing.length || !course.creditHours
                    || SPECIAL.test(course.title) || hoursLeft <= 0 || (course.list && lists.has(course.list))) {
                    return false;
                }
                hoursLeft -= course.creditHours;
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
    const labs = sorted.filter(({together}) => together.length);
    const rest = sorted.filter(({together}) => !together.length);
    for (const lab of labs) {
        const lectures = lab.together.map((tag) => rest.findIndex((course) => course.tag === tag));
        if (!lectures.includes(-1)) {
            rest.splice(Math.max(...lectures) + 1, 0, lab);
        }
    }
    return rest.filter(({labs: required}) => required.every((lab) => rest.some(({tag}) => tag === lab)));
}

// Students arrange these with their department, and some take a whole semester.
const SPECIAL = /internship|training|practicum|field experience|project|thesis|capstone|independent study/i;
