import type {ScheduleSectionAPI} from "../../typed/schedule.ts";
import type {Student} from "./eligibility.ts";
import type {OfferedCourse} from "./needs.ts";
import {planSchedule} from "./planner.ts";

// Courses come in different sizes, so the target can't always be met exactly.
const OVERSHOOT = 2;
const NORMAL_MAXIMUM = 19;

/**
 * Adds courses in order while they still fit together in open sections, up to
 * the credit hours the student wants. It only goes over when it would fall short.
 */
export function pickFittingCourses(
    candidates: Pick<OfferedCourse, "tag" | "together" | "labs">[],
    sections: ScheduleSectionAPI[],
    student: Student,
    selected: string[],
    target: number,
): string[] {
    const picked = [...selected];
    let creditHours = selected.length ? planSchedule({courses: selected, sections, student}).schedule?.creditHours ?? 0 : 0;
    for (const limit of [target, Math.max(target, Math.min(target + OVERSHOOT, NORMAL_MAXIMUM))]) {
        for (const {tag: course, together, labs} of candidates) {
            if (creditHours >= target) {
                return picked;
            }
            if (picked.includes(course) || !together.every((lecture) => picked.includes(lecture))) {
                continue;
            }
            const added = [course, ...labs.filter((lab) => !picked.includes(lab))];
            const {schedule, unavailable} = planSchedule({courses: [...picked, ...added], sections, student});
            if (schedule && !unavailable.length && schedule.creditHours <= limit && !schedule.warnings.some(({type}) => type !== "no_time")) {
                picked.push(...added);
                creditHours = schedule.creditHours;
            }
        }
    }
    return picked;
}
