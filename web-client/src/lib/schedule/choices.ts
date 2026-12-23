import type {ScheduleMeetingAPI, ScheduleSectionAPI} from "../../typed/schedule.ts";
import {likelyRestriction, reservedCampus, type Campus, type Student} from "./eligibility.ts";

/** One way to take a course: a section, plus its lab when they are linked. */
export interface Choice {
    course: string;
    sections: ScheduleSectionAPI[];
    /** The section that carries the credit hours. */
    main: ScheduleSectionAPI;
    creditHours: number;
    campus: Campus | null;
    classes: Slot[];
    exams: Slot[];
    /** Identifies who teaches the course, to keep a professor between schedules. */
    professor: string | null;
    /** The professor's score as shown on SpaceRead, or null without reviews. */
    score: number | null;
    /** The score to compare with, which doesn't trust a handful of reviews. */
    fairScore: number;
    full: boolean;
    restriction: "college" | "year" | null;
    /** The section must be taken with another one, but the university doesn't say which. */
    missingLink: boolean;
}

export interface Slot {
    day: number;
    start: number;
    end: number;
    startDate: string;
    endDate: string;
    onCampus: boolean;
}

export type UnavailableReason = "not_offered" | "other_campus";

// A score starts from a typical 3.5 and moves as reviews come in. One 5-star
// review counts as 3.75, while forty at 4.5 count as 4.39.
const TYPICAL_SCORE = 3.5;
const TYPICAL_WEIGHT = 5;

export function fairScore(score: number | null, reviewCount: number): number {
    if (score === null || reviewCount <= 0) {
        return TYPICAL_SCORE;
    }
    return (TYPICAL_SCORE * TYPICAL_WEIGHT + score * reviewCount) / (TYPICAL_WEIGHT + reviewCount);
}

export function buildChoices(
    course: string,
    sectionsByCrn: Map<string, ScheduleSectionAPI>,
    student: Student,
): Choice[] | UnavailableReason {
    const sections = Array.from(sectionsByCrn.values()).filter((section) => section.course_tag === course);
    if (!sections.length) {
        return "not_offered";
    }

    // Labs listed on their own carry no credit and can't stand in for the course.
    const hasCredit = sections.some((section) => section.credit_hours > 0);
    const choices = new Map<string, Choice>();
    for (const section of sections) {
        if (hasCredit && section.credit_hours === 0) {
            continue;
        }
        for (const group of sectionGroups(section, sectionsByCrn)) {
            const key = group.map(({crn}) => crn).sort().join("+");
            const choice = toChoice(course, section, group, student);
            if (choice && !choices.has(key)) {
                choices.set(key, choice);
            }
        }
    }

    const all = Array.from(choices.values());
    const attendable = all.filter(({campus}) => !campus || !student.campus || campus === student.campus);
    if (attendable.length) {
        return attendable;
    }
    return all.length ? "other_campus" : "not_offered";
}

function sectionGroups(section: ScheduleSectionAPI, sectionsByCrn: Map<string, ScheduleSectionAPI>): ScheduleSectionAPI[][] {
    const groups: ScheduleSectionAPI[][] = [];
    for (const crns of section.linked ? section.links ?? [] : []) {
        const linked = crns.map((crn) => sectionsByCrn.get(crn));
        if (linked.every((other): other is ScheduleSectionAPI => other !== undefined)) {
            groups.push([section, ...linked]);
        }
    }
    return groups.length ? groups : [[section]];
}

function toChoice(course: string, main: ScheduleSectionAPI, sections: ScheduleSectionAPI[], student: Student): Choice | null {
    const campuses = new Set(sections.map(reservedCampus).filter((campus) => campus !== null));
    const classes = sections.map((section) => slots(section, "class"));
    if (campuses.size > 1 || classes.some((own, i) => classes.slice(i + 1).some((other) => overlaps(own, other)))) {
        return null;
    }

    const primary = main.instructors.filter((instructor) => instructor.is_primary);
    const teachers = primary.length ? primary : main.instructors;
    const reviewed = teachers.filter((teacher) => teacher.score !== null && teacher.review_count > 0);
    return {
        course,
        sections,
        main,
        // Some labs repeat the credit hours of their lecture.
        creditHours: Math.max(...sections.map((section) => section.credit_hours)),
        campus: Array.from(campuses)[0] ?? null,
        classes: classes.flat(),
        exams: sections.flatMap((section) => slots(section, "final")),
        professor: teachers.length ? teachers[0].professor_email ?? teachers[0].name : null,
        score: average(reviewed.map((teacher) => teacher.score!)),
        fairScore: average(reviewed.map((teacher) => fairScore(teacher.score, teacher.review_count))) ?? TYPICAL_SCORE,
        full: sections.some((section) => section.seats_available <= 0),
        restriction: sections.map((section) => likelyRestriction(section, student)).find((reason) => reason !== null) ?? null,
        missingLink: main.linked && sections.length === 1,
    };
}

function slots(section: ScheduleSectionAPI, kind: ScheduleMeetingAPI["kind"]): Slot[] {
    return section.meetings.flatMap((meeting) => {
        const {start, end} = meeting;
        if (meeting.kind !== kind || start === null || end === null) {
            return [];
        }
        return meeting.days.map((day) => ({
            day, start, end,
            startDate: meeting.start_date,
            endDate: meeting.end_date,
            onCampus: section.campus !== "Online",
        }));
    });
}

export function overlaps(first: Slot[], second: Slot[]): boolean {
    return first.some((a) => second.some((b) =>
        a.day === b.day && a.start < b.end && b.start < a.end
        // Some courses only run for part of the term.
        && a.startDate <= b.endDate && b.startDate <= a.endDate));
}

export function average(values: number[]): number | null {
    return values.length ? values.reduce((total, value) => total + value, 0) / values.length : null;
}
