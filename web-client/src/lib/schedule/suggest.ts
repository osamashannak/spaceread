import type {ScheduleSectionAPI} from "../../typed/schedule.ts";
import type {Student} from "./eligibility.ts";
import {isLabOf, needEachOther, type OfferedCourse} from "./needs.ts";
import {planSchedule} from "./planner.ts";

// Courses come in different sizes, so the target can't always be met exactly.
const OVERSHOOT = 2;
const NORMAL_MAXIMUM = 19;

/**
 * Adds courses in order while they still fit together in open sections, up to
 * the credit hours the student wants. It only goes over when it would fall short,
 * or to take a lab with its lecture.
 */
export function pickFittingCourses(
    candidates: Pick<OfferedCourse, "tag" | "creditHours" | "together" | "either">[],
    sections: ScheduleSectionAPI[],
    student: Student,
    selected: string[],
    target: number,
): string[] {
    const picked = [...selected];
    let creditHours = selected.length ? planSchedule({courses: selected, sections, student}).schedule?.creditHours ?? 0 : 0;
    const most = Math.max(target, Math.min(target + OVERSHOOT, NORMAL_MAXIMUM));
    for (const limit of [target, most]) {
        for (const candidate of candidates) {
            const {tag: course, together, either} = candidate;
            if (creditHours >= target) {
                return picked;
            }
            const partners = together.filter((other) => !picked.includes(other));
            if (picked.includes(course) || either.some((other) => picked.includes(other))
                || !partners.every((other) => candidates.some((partner) => partner.tag === other && needEachOther(candidate, partner)))) {
                continue;
            }
            const added = [course, ...partners];
            const labs = candidates.filter((lab) => !picked.includes(lab.tag) && isLabOf(lab, course)
                && lab.together.every((other) => picked.includes(other) || added.includes(other))).map(({tag}) => tag);
            for (const [group, allowed] of [...(labs.length ? [[[...added, ...labs], most] as const] : []), [added, limit] as const]) {
                const {schedule, unavailable} = planSchedule({courses: [...picked, ...group], sections, student});
                if (schedule && !unavailable.length && schedule.creditHours <= allowed && !schedule.warnings.some(({type}) => type !== "no_time")) {
                    picked.push(...group);
                    creditHours = schedule.creditHours;
                    break;
                }
            }
        }
    }
    return picked;
}
