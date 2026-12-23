import type {ScheduleSectionAPI} from "../../typed/schedule.ts";
import {isTooEarly, remainingNeeds, suggestionOrder, type NeedsRequest} from "./needs.ts";
import {pickFittingCourses} from "./suggest.ts";

/** The API sends the classes of this many courses at a time, and a week can't have more. */
export const MAX_COURSES = 12;
const MAX_CHOICES = 2 * MAX_COURSES;
// Close enough to the credit hours a student asked for.
export const CLOSE = 2;
// Fewer credit hours than this need an approval.
export const MINIMUM = 12;
// How often to look for other courses when the first ones don't fit.
const ROUNDS = 3;

interface FillRequest extends Omit<NeedsRequest, "taking"> {
    /** What is in the week already, which stays. */
    courses: string[];
    /** Credit hours to reach. */
    goal: number;
    /** Courses not to add. */
    skip?: ReadonlySet<string>;
    loadSections: (courses: string[]) => Promise<ScheduleSectionAPI[] | undefined>;
}

/** Adds suggested courses that fit, up to the credit hours. Undefined when their times can't be loaded. */
export async function fillWeek({courses, goal, skip, loadSections, ...request}: FillRequest): Promise<string[] | undefined> {
    const {student, passed, offered} = request;
    const sizes = new Map(offered.courses.map(({tag, credit_hours}) => [tag, credit_hours]));
    const hoursOf = (tags: string[]) => tags.reduce((sum, tag) => sum + (sizes.get(tag) ?? 0), 0);
    const tried = new Set(skip);
    let picked = courses;

    /** Whether there is a reason to add more. Advanced courses aren't worth it for a credit or two. */
    const wantsMore = (early: boolean) => {
        const hours = hoursOf(picked);
        return picked.length < MAX_COURSES && hours < goal && !(early && hours >= goal - CLOSE && hours >= Math.min(goal, MINIMUM));
    };

    for (const early of [false, true]) {
        for (let round = 0; round < ROUNDS && wantsMore(early); round++) {
            const needs = remainingNeeds({...request, taking: picked})
                .map((section) => ({...section, courses: section.courses.filter(({tag}) => !tried.has(tag))}));
            const candidates = suggestionOrder(needs, passed, picked)
                .filter(({tag}) => !picked.includes(tag) && isTooEarly(tag, passed) === early);
            if (!candidates.length) {
                break;
            }
            for (let i = 0; i < candidates.length && wantsMore(early); i += MAX_CHOICES) {
                const batch = candidates.slice(i, i + MAX_CHOICES);
                const tags = batch.map(({tag}) => tag);
                const loaded = await Promise.all([picked, tags.slice(0, MAX_COURSES), tags.slice(MAX_COURSES)].map((some) => some.length ? loadSections(some) : []));
                if (loaded.includes(undefined)) {
                    return undefined;
                }
                picked = pickFittingCourses(batch, loaded.flatMap((some) => some ?? []), student, picked, goal).slice(0, MAX_COURSES);
                tags.forEach((tag) => tried.add(tag));
            }
        }
    }
    return picked;
}
