import type {ScheduleSectionAPI} from "../../typed/schedule.ts";
import type {Student} from "./eligibility.ts";
import {planSchedule} from "./planner.ts";

// UAEU's usual minimum. Students add more themselves if they want a fuller semester.
const TARGET_CREDIT_HOURS = 12;

/** Adds courses in order while they still fit together in open sections. */
export function pickFittingCourses(
    candidates: string[],
    sections: ScheduleSectionAPI[],
    student: Student,
    selected: string[] = [],
): string[] {
    const picked = [...selected];
    let creditHours = selected.length ? planSchedule({courses: selected, sections, student}).schedule?.creditHours ?? 0 : 0;
    for (const course of candidates) {
        if (creditHours >= TARGET_CREDIT_HOURS) {
            break;
        }
        if (picked.includes(course)) {
            continue;
        }
        const {schedule, unavailable} = planSchedule({courses: [...picked, course], sections, student});
        if (schedule && !unavailable.length && !schedule.warnings.some(({type}) => type !== "no_time")) {
            picked.push(course);
            creditHours = schedule.creditHours;
        }
    }
    return picked;
}
