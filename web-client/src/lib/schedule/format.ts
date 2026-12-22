import type {ScheduleSectionAPI} from "../../typed/schedule.ts";
import type {Choice} from "./choices.ts";

export const DAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

export const shortDay = (day: number) => DAY_NAMES[day].slice(0, 3);

/** 570 becomes "9:30 AM". */
export function formatTime(minutes: number): string {
    const hours = Math.floor(minutes / 60);
    return `${hours % 12 || 12}:${String(minutes % 60).padStart(2, "0")} ${hours < 12 ? "AM" : "PM"}`;
}

/** The university writes names as "Ezzerouali, Souad". */
export function formatProfessor(name: string): string {
    const [last, first] = name.split(/,\s*/, 2);
    return first ? `${first} ${last}` : name;
}

/** Sums up when a section meets, such as "Mon, Wed · 9:30 AM – 10:45 AM". */
export function describeMeetings(section: ScheduleSectionAPI): {days: string; times: string; room: string}[] {
    // Some sections list every day on its own, even when nothing else differs.
    const merged = new Map<string, {days: Set<number>; times: string; room: string}>();
    for (const {kind, days, start, end, ...meeting} of section.meetings) {
        if (kind !== "class" || start === null || end === null) {
            continue;
        }
        const times = `${formatTime(start)} – ${formatTime(end)}`;
        const room = section.campus === "Online" ? "Online" : [meeting.building, meeting.room].filter(Boolean).join(" ");
        const same = merged.get(times + room) ?? {days: new Set<number>(), times, room};
        days.forEach((day) => same.days.add(day));
        merged.set(times + room, same);
    }
    return Array.from(merged.values())
        .filter(({days}) => days.size)
        .map(({days, times, room}) => ({days: Array.from(days).sort().map(shortDay).join(", "), times, room}));
}

/** The final exam, such as "Sat 8 May, 2:30 PM". */
export function describeExam(section: ScheduleSectionAPI): string | null {
    const exam = section.meetings.find(({kind, start}) => kind === "final" && start !== null);
    if (!exam) {
        return null;
    }
    const date = new Date(`${exam.start_date}T12:00:00`);
    const day = date.toLocaleDateString("en-GB", {weekday: "short", day: "numeric", month: "short"}).replace(",", "");
    return `${day}, ${formatTime(exam.start!)}`;
}

/** Gives each course its own color, the same one on every screen. */
export function courseColors(courses: string[]): Map<string, number> {
    return new Map([...courses].sort((a, b) => a.localeCompare(b)).map((course, index) => [course, index % 8]));
}

/** Sorts choices by when a student first goes to them. */
export function inWeekOrder(choices: Choice[]): Choice[] {
    const firstClass = ({classes}: Choice) => Math.min(...classes.map(({day, start}) => day * 1440 + start));
    // Courses without a time come last, and stay in order.
    return [...choices].sort((a, b) => firstClass(a) - firstClass(b) || 0);
}

/** Joins names, such as "A, B and C". */
export function listNames(names: string[], word = "and"): string {
    return names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} ${word} ${names[names.length - 1]}`;
}

export const plural = (count: number, word: string) => `${count.toLocaleString("en")} ${word}${count === 1 ? "" : "s"}`;

/** The element with a course's details, so the week can scroll to it. */
export const classId = (course: string) => `class-${course}`;
