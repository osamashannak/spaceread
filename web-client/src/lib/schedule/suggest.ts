import type {ScheduleSectionAPI} from "../../typed/schedule.ts";
import type {Student} from "./eligibility.ts";
import {isLabOf, needEachOther, type OfferedCourse} from "./needs.ts";
import {planSchedule} from "./planner.ts";

// Courses come in different sizes, so the target can't always be met exactly.
const OVERSHOOT = 2;
const NORMAL_MINIMUM = 12;
const NORMAL_MAXIMUM = 19;
// Keeps the page quick when hardly anything fits together.
const MOST_TRIES = 80;

type Candidate = Pick<OfferedCourse, "tag" | "creditHours" | "together" | "either">;

/** Courses that are added at once: one course with what it can't go without, and its labs. */
interface Group {
    courses: string[];
    labs: string[];
    /** What has to be picked before. */
    needs: string[];
    /** Courses that count for the same thing, so they can't be added too. */
    either: string[];
    hours: number;
    labHours: number;
}

/**
 * Adds the earliest courses that together come closest to the credit hours the
 * student wants, and that fit in open sections. A lab goes with its lecture,
 * even when that's a credit more.
 */
export function pickFittingCourses(
    candidates: Candidate[],
    sections: ScheduleSectionAPI[],
    student: Student,
    selected: string[],
    target: number,
): string[] {
    const plan = (courses: string[]) => planSchedule({courses, sections, student});
    const start = selected.length ? plan(selected).schedule?.creditHours ?? 0 : 0;
    if (start >= target) {
        return [...selected];
    }

    const groups = groupCandidates(candidates.filter(({tag}) => !selected.includes(tag)), sections, selected);
    // Every total that the groups from here on can still add.
    const reachable: Set<number>[] = Array.from({length: groups.length + 1}, () => new Set([0]));
    for (let i = groups.length - 1; i >= 0; i--) {
        const {hours, labHours} = groups[i];
        reachable[i] = new Set(Array.from(reachable[i + 1]).flatMap((sum) => [sum, sum + hours, sum + hours + labHours]));
    }

    const tried = new Map<string, number | null>();
    /** The credit hours of courses that fit together, or null. */
    const fit = (courses: string[]) => {
        const key = [...courses].sort().join();
        let hours = tried.get(key);
        if (hours === undefined) {
            const {schedule, unavailable} = plan(courses);
            hours = schedule && !unavailable.length && !schedule.warnings.some(({type}) => type !== "no_time") ? schedule.creditHours : null;
            tried.set(key, hours);
        }
        return hours;
    };

    const distance = (hours: number) => distanceTo(target, hours);
    let best = {courses: [...selected], hours: start};
    const search = (from: number, picked: string[], hours: number, goal: number): boolean => {
        if (distance(hours) < distance(best.hours)) {
            best = {courses: picked, hours};
        }
        if (hours === goal) {
            return true;
        }
        for (let i = from; i < groups.length && tried.size < MOST_TRIES; i++) {
            if (!reachable[i].has(goal - hours)) {
                return false;
            }
            const {courses, labs, needs, either, hours: own, labHours} = groups[i];
            if (either.some((other) => picked.includes(other)) || !needs.every((other) => picked.includes(other))) {
                continue;
            }
            // A class isn't left out only because its lab makes it harder to reach the exact number.
            const keep = labs.length > 0 && hours + own <= target;
            const rest = (size: number) => reachable[i + 1].has(goal - hours - size);
            if (!keep && !rest(own) && !rest(own + labHours)) {
                continue;
            }
            const withLabs = labs.length ? [...picked, ...courses, ...labs] : null;
            const labsFit = withLabs && fit(withLabs);
            // Only goes without its lab when that doesn't fit.
            const next = withLabs && labsFit ? withLabs : [...picked, ...courses];
            const total = labsFit ?? fit(next);
            if (total !== null && total <= goal && search(i + 1, next, total, goal)) {
                return true;
            }
            if (total !== null && keep) {
                return false;
            }
        }
        return false;
    };

    const goals = Array.from({length: target + OVERSHOOT + 1}, (_, hours) => hours)
        .filter((hours) => hours > start && distance(hours) < distance(start))
        .sort((a, b) => distance(a) - distance(b));
    for (const goal of goals) {
        if (distance(goal) >= distance(best.hours) || search(0, [...selected], start, goal)) {
            break;
        }
    }
    return best.courses;
}

/** How far a total is from what the student wants. More is a little better than less. */
function distanceTo(target: number, hours: number): number {
    if (hours > Math.max(target, Math.min(target + OVERSHOOT, NORMAL_MAXIMUM))) {
        return Infinity;
    }
    // Fewer than 12 needs an approval, so that's only for when nothing else fits.
    const tooFew = target >= NORMAL_MINIMUM && hours < NORMAL_MINIMUM;
    return hours >= target ? hours - target : target - hours + 0.5 + (tooFew ? OVERSHOOT : 0);
}

function groupCandidates(candidates: Candidate[], sections: ScheduleSectionAPI[], selected: string[]): Group[] {
    const size = new Map<string, number>();
    sections.forEach(({course_tag, credit_hours}) => size.set(course_tag, Math.max(credit_hours, size.get(course_tag) ?? 0)));
    const hoursOf = (courses: string[]) => courses.reduce((sum, tag) => sum + (size.get(tag) ?? 0), 0);

    const grouped = new Set<string>();
    return candidates.flatMap((candidate): Group[] => {
        const {tag, together, either} = candidate;
        if (grouped.has(tag)) {
            return [];
        }
        const others = together.filter((other) => !selected.includes(other));
        const partners = others.filter((other) => candidates.some((partner) => partner.tag === other && needEachOther(candidate, partner)));
        const courses = [tag, ...partners];
        const labs = candidates
            .filter((lab) => !courses.includes(lab.tag) && !grouped.has(lab.tag) && isLabOf(lab, tag)
                && lab.together.every((other) => selected.includes(other) || courses.includes(other)))
            .map((lab) => lab.tag);
        [...courses, ...labs].forEach((course) => grouped.add(course));
        return [{courses, labs, needs: others.filter((other) => !partners.includes(other)), either, hours: hoursOf(courses), labHours: hoursOf(labs)}];
    });
}
