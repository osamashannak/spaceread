import type {Degree, DegreeBlock, DegreeCatalog} from "../../typed/degree.ts";
import type {ScheduleCatalogAPI, ScheduleCourseAPI} from "../../typed/schedule.ts";
import {describeYears, likelyRestriction, reservedCampus, type Student} from "./eligibility.ts";
import {MOSTLY_REQUIRED, REMOVED_COURSES} from "./catalogs.ts";
import {electivesFor, placeholdersOf, USUAL_HOURS} from "./open_courses.ts";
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
    /** Credit hours that list still needs. */
    listHours?: number;
    /** It counts, but isn't worth suggesting. */
    onlyIfAsked?: true;
    /** What the student hasn't passed yet. In each list, any one course is enough. */
    missing: string[][];
    /** Courses to take in the same semester, such as the lecture of a lab. */
    together: string[];
    /** Courses that count instead of this one, when the degree only needs one of them. */
    either: string[];
}

// With more courses than this to choose from, naming them all is too much.
const FEW_OPTIONS = 3;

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
    /** What nothing current replaces, when nothing else counts either. */
    retired: string[];
}

export interface NeedsRequest {
    degree: Degree;
    catalog: DegreeCatalog;
    offered: ScheduleCatalogAPI;
    student: Student;
    /** Null when the student skipped the question, so nothing can be said about prerequisites. */
    passed: ReadonlySet<string> | null;
    /** Picked for this semester, so their lists need fewer hours. */
    taking?: string[];
}

/** Whether any one of the courses completes a list that still needs these hours. The catalog doesn't know the hours of every course. */
const oneIsEnough = (courses: string[], hours: number, {courses: known}: DegreeCatalog) => {
    const sizes = courses.map((tag) => known[tag]?.[1] ?? 0).filter((size) => size > 0);
    return hours > 0 && courses.length > 1 && sizes.length > 0 && sizes.every((size) => size >= hours);
};

/** Every set of courses where the degree only asks for one. */
export const alternativesIn = (degree: Degree, catalog: DegreeCatalog): string[][] => [
    ...(degree.either ?? []),
    ...degree.groups.flatMap(({blocks}) => blocks).filter(({courses, hours}) => oneIsEnough(courses, hours, catalog)).map(({courses}) => courses),
];

const ORDER: NeedSection["kind"][] = ["required", "general", "choice", "track", "free"];

/** Lists what a student still needs for their degree, limited to what they can take this term. */
export function remainingNeeds({degree, catalog, offered, student, passed, taking = []}: NeedsRequest): NeedSection[] {
    const offeredByTag = new Map(offered.courses.map((course) => [course.tag, course]));
    const listed = new Set<string>();
    const sections = new Map<string, NeedSection>();
    const hoursOf = (tag: string) => catalog.courses[tag]?.[1] ?? 0;
    const retired = new Set(catalog.retired);

    const subjectOf = (tag: string) => tag.replace(/\d.*/, "");
    const eitherIn = ({courses, oneSubject}: DegreeBlock) => (tag: string) => [
        ...(degree.either ?? []).filter((options) => options.includes(tag)).flat().filter((other) => other !== tag),
        ...(oneSubject ? courses.filter((other) => subjectOf(other) !== subjectOf(tag)) : []),
    ];

    /** What is left of every list, after these courses. */
    const progress = (done: ReadonlySet<string>) => degree.groups.map((group) => {
        const shared = group.hours !== undefined;
        const general = group.title === "General Education";
        const blocks = group.blocks.map((block) => {
            const either = eitherIn(block);
            const sum = (tags: string[]) => tags.reduce((total, tag) => total + hoursOf(tag), 0);
            const passedHere = block.courses.filter((tag) => done.has(tag));
            const bySubject = passedHere.map((tag) => passedHere.filter((other) => subjectOf(other) === subjectOf(tag)));
            // Another language is no reason to start over with the first.
            const counted = block.oneSubject ? bySubject.reduce((most, tags) => sum(tags) > sum(most) ? tags : most, [])
                // Only one of two alternatives counts, even when both were passed.
                : passedHere.filter((tag) => !either(tag).some((other) => done.has(other) && block.courses.indexOf(other) < block.courses.indexOf(tag)));
            const ticked = placeholdersOf(block).filter((tag) => done.has(tag)).length * USUAL_HOURS;
            const removed = block.courses.length > 0 && block.courses.every((tag) => REMOVED_COURSES.has(tag));
            const left = removed ? 0 : Math.max(0, block.hours - sum(counted) - ticked);
            const options = block.courses.filter((tag) => !done.has(tag)
                && (block.oneSubject && counted.length ? subjectOf(tag) === subjectOf(counted[0]) : !either(tag).some((other) => done.has(other))));
            const one = oneIsEnough(options, left, catalog);
            const all = options.length > 0 && (block.hours >= sum(block.courses) * MOSTLY_REQUIRED || (one && general && !shared && options.length <= FEW_OPTIONS));
            return {...block, left, options, either, one, all};
        });
        // Several lists can share fewer hours than they add up to.
        const left = blocks.reduce((sum, block) => sum + block.left, 0);
        const earned = (some: typeof blocks) => some.reduce((sum, block) => sum + block.hours - block.left, 0);
        // Half a language counts for nothing until the other half is done too.
        const half = blocks.find((block) => block.oneSubject && block.left > 0 && block.left < block.hours);
        const others = Math.max(0, (group.hours ?? 0) - earned(blocks.filter((block) => block !== half)));
        const sharedLeft = half ? Math.min(others, half.left + Math.max(0, others - half.hours)) : others;
        // Starting a language takes two semesters, and one that is started makes up for two other courses.
        const onlyIfAsked = (block: DegreeBlock) => shared && (half ? block !== half && others <= half.hours : Boolean(block.oneSubject));
        return {...group, blocks, shared, general, onlyIfAsked, left: shared ? sharedLeft : left};
    });

    const groups = progress(new Set([...(passed ?? []), ...taking]));
    // What can still count for something else isn't a free elective yet.
    const undecided = new Set(progress(passed ?? new Set()).filter(({left}) => left > 0)
        .flatMap(({blocks}) => blocks.filter(({left}) => left > 0).flatMap(({options, oneSubject, courses}) => oneSubject ? courses : options)));
    const electives = electivesFor(degree, catalog).filter((tag) => !passed?.has(tag) && !undecided.has(tag));

    for (const group of groups) {
        const {general} = group;
        const counted = new Set<NeedSection>();
        for (const block of group.left > 0 ? group.blocks : []) {
            if (block.left === 0) {
                continue;
            }
            const free = block.courses.length === 0;
            if (free && block.title === "Free electives") {
                const courses = electives.flatMap((tag) => {
                    const course = offeredByTag.get(tag);
                    const described = course && describeOffered(course, offered, student, passed);
                    return described && isReadyFor(described) ? described : [];
                });
                const left = block.left - courses.filter(({tag}) => taking.includes(tag)).reduce((sum, {creditHours}) => sum + creditHours, 0);
                const options = courses.filter(({tag}) => !taking.includes(tag));
                const one = left <= USUAL_HOURS;
                if (left > 0) {
                    sections.set(block.title, {
                        kind: "free", title: block.title, hoursLeft: left, all: false, notOffered: [], retired: [],
                        courses: options.map((course) => ({...course, either: one ? options.filter((other) => other !== course).map(({tag}) => tag) : []})),
                    });
                }
                continue;
            }
            const all = block.all && !group.shared;
            const kind = free ? "free" : group.track ? "track" : general ? "general" : all ? "required" : "choice";
            const title = free ? block.title
                : kind === "required" ? "For your major"
                    : kind === "general" ? (all ? "General education" : "General education choices")
                        : [group.title, group.shared ? "" : block.title].filter(Boolean).join(": ");
            let section = sections.get(title);
            if (!section) {
                section = {kind, title, hoursLeft: 0, all, courses: [], notOffered: [], retired: []};
                sections.set(title, section);
            }
            if (!group.shared || !counted.has(section)) {
                section.hoursLeft += group.shared ? group.left : block.left;
                counted.add(section);
            }
            const list = group.shared || (general && (block.one || !all)) ? block.title : "";
            // Only worth asking about when nothing else counts.
            const stuck = all || block.options.every((tag) => retired.has(tag));
            for (const tag of block.options) {
                // The first list that needs a course is the one to show it in.
                if (listed.has(tag)) {
                    continue;
                }
                listed.add(tag);
                const course = offeredByTag.get(tag);
                const available = course && describeOffered(course, offered, student, passed);
                if (available) {
                    const others = block.one ? block.options.filter((other) => other !== tag) : [];
                    section.courses.push({...available, either: Array.from(new Set([...block.either(tag), ...others])), ...(list && {list, listHours: block.left}),
                        ...(group.onlyIfAsked(block) && {onlyIfAsked: true})});
                } else if (retired.has(tag)) {
                    section.retired.push(...(stuck ? [tag] : []));
                } else {
                    section.notOffered.push(tag);
                }
            }
        }
    }

    const result = Array.from(sections.values());
    const available = new Set(result.flatMap(({courses}) => courses.map(({tag}) => tag)));
    for (const section of result) {
        section.courses = section.courses.map((course) => ({...course, either: course.either.filter((tag) => available.has(tag))}))
            // Free electives already start with the most common ones.
            .sort(section.kind === "free" ? (a, b) => Number(b.open) - Number(a.open) : compareCourses);
    }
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

/** Whether it's meant for this student now, even when every seat is taken. */
export const isReadyFor = ({restriction, missing}: OfferedCourse) => !restriction && !missing.length;

/** Whether a student can register for it today, as far as we know. */
export const canTakeNow = (course: OfferedCourse) => course.open && isReadyFor(course);

/** Puts courses together when only one of them is needed. The others stay on their own. */
export function groupChoices(courses: OfferedCourse[]): OfferedCourse[][] {
    const grouped = new Set<string>();
    return courses.flatMap((course) => {
        if (grouped.has(course.tag)) {
            return [];
        }
        const group = courses.filter(({tag}) => tag === course.tag || (course.either.includes(tag) && !grouped.has(tag)));
        group.forEach(({tag}) => grouped.add(tag));
        return [group];
    });
}

/**
 * Everything that counts for the same area as the courses that can be taken now,
 * so a student sees that there are others and why they can't have them. What
 * comes after another choice, such as Korean 2 after Korean 1, isn't one yet.
 */
export function wholeArea(group: OfferedCourse[], needs: NeedSection[], selected: string[]): OfferedCourse[] {
    const [first] = group;
    if (!first.list) {
        return group;
    }
    const area = [first.tag, ...first.either];
    const others = needs.flatMap(({courses}) => courses).filter(({tag, list, missing}) =>
        list === first.list && first.either.includes(tag) && !group.some((course) => course.tag === tag)
        && (selected.includes(tag) || !missing.flat().some((earlier) => area.includes(earlier))));
    return [...group, ...others];
}

/** Courses the student can register in now come first, then the earliest in the degree. */
function compareCourses(a: OfferedCourse, b: OfferedCourse): number {
    const rank = (course: OfferedCourse) =>
        Number(course.restriction !== null) * 4 + Number(course.missing.length > 0) * 2 + Number(!course.open);
    return rank(a) - rank(b) || courseLevel(a.tag) - courseLevel(b.tag) || a.tag.localeCompare(b.tag);
}

/** The first digit of a course number, such as 3 for a 300-level course. */
export function courseLevel(tag: string): number {
    return Number(tag.match(/\d/)?.[0] ?? 0);
}

/** Whether a course is more than a level above what the student has passed. */
export const isTooEarly = (tag: string, passed: ReadonlySet<string> | null): boolean =>
    passed !== null && courseLevel(tag) > 1 + Math.max(0, ...Array.from(passed, courseLevel));

/**
 * Orders the courses to suggest: two for the major, then one for general
 * education, and so on. Free electives come after those, and courses that are too
 * early come last. Nothing comes from a concentration until there is a choice.
 */
export function suggestionOrder(needs: NeedSection[], passed: ReadonlySet<string> | null, taking: string[] = []): OfferedCourse[] {
    // Alternatives for when the first one doesn't fit.
    const spare: OfferedCourse[] = [];
    // Projects and capstones, for students who already take courses at that level.
    const last: OfferedCourse[] = [];
    const ready = (kind: NeedSection["kind"]) => needs
        .filter((section) => section.kind === kind)
        .flatMap((section) => {
            const lists = new Set<string>();
            const counted = new Set<string>();
            let hoursLeft = section.hoursLeft;
            return section.courses.filter((course) => {
                if (!canTakeNow(course) || !course.creditHours || course.onlyIfAsked) {
                    return false;
                }
                if (SPECIAL.test(course.title)) {
                    if (passed && Array.from(passed, courseLevel).includes(courseLevel(course.tag))) {
                        last.push(course);
                    }
                    return false;
                }
                if (course.either.some((other) => counted.has(other))) {
                    if (spare.filter(({either}) => either.includes(course.tag)).length < FEW_OPTIONS - 1) {
                        spare.push(course);
                    }
                    return false;
                }
                if (hoursLeft <= 0 || (course.list && lists.has(course.list))) {
                    return false;
                }
                hoursLeft -= course.creditHours;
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
    const tooEarly = (course: OfferedCourse) => isTooEarly(course.tag, passed);
    order.push(...spare.splice(0));
    const free = [...ready("free"), ...spare];
    const sorted = [...order.filter((course) => !tooEarly(course)), ...last, ...free, ...order.filter(tooEarly)];

    // A lab comes right after its lecture, or not at all.
    const labsOf = (lecture: string) => sorted.filter((course) => isLabOf(course, lecture) && !ordered.has(course));
    const byTag = new Map(sorted.map((course) => [course.tag, course]));
    const ordered = new Set<OfferedCourse>();
    let waiting: OfferedCourse[] = [];
    const add = (course: OfferedCourse) => {
        const pending = course.together.filter((tag) => !taking.includes(tag)).map((tag) => byTag.get(tag)).filter((other) => !other || !ordered.has(other));
        if (!pending.every((other) => other && needEachOther(course, other))) {
            return false;
        }
        [course, ...pending].forEach((next) => ordered.add(next!));
        return true;
    };
    taking.flatMap(labsOf).forEach(add);
    for (const course of sorted) {
        if (ordered.has(course)) {
            continue;
        }
        if (!add(course)) {
            waiting.push(course);
            continue;
        }
        labsOf(course.tag).forEach(add);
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

// Meant for the end of a degree, and students often arrange them with their department.
const SPECIAL = /internship|training|practicum|field experience|project|thesis|capstone|independent study/i;

/** Whether it's the lab of a lecture that has its own course code. */
export const isLabOf = (course: Pick<OfferedCourse, "creditHours" | "together">, lecture: string) =>
    course.creditHours === 1 && course.together.includes(lecture);
