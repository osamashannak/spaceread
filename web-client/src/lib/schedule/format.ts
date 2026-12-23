import type {ScheduleSectionAPI} from "../../typed/schedule.ts";
import type {Choice, Slot} from "./choices.ts";
import type {Campus} from "./eligibility.ts";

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

const COLORS = 8;

/** Gives each course its own color, without changing the ones that already have one. */
export function courseColors(courses: string[], current: Record<string, number> = {}): Record<string, number> {
    const colors = Object.fromEntries(courses.filter((course) => course in current).map((course) => [course, current[course]]));
    for (const course of courses) {
        const used = Object.values(colors);
        const free = Array.from({length: COLORS}, (_, color) => color).find((color) => !used.includes(color));
        colors[course] ??= free ?? used.length % COLORS;
    }
    return colors;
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

/** The room for one class, since a course can meet in several. */
export function roomOf({sections}: Choice, {day, start}: Slot): string {
    for (const {campus, meetings} of sections) {
        const meeting = meetings.find((other) => other.kind === "class" && other.start === start && other.days.includes(day));
        if (meeting) {
            return campus === "Online" ? "Online" : [meeting.building, meeting.room].filter(Boolean).join(" ");
        }
    }
    return "";
}

// UAEU's campus map puts these class buildings on one side, and its labs in between for everyone.
const SIDES: Record<string, Campus | "shared"> = {C: "female", F: "male", H: "male", E: "shared"};

/** Which side of the campus a room such as "C1 0012" is on. */
export const sideOf = (room: string) => /^[CEFH]\d /.test(`${room} `) ? SIDES[room[0]] : null;

export const SIDE_NAMES = {female: "Female side", male: "Male side", shared: "Shared"};

/** What to look for in registration, such as "Section 01 + lab 51". */
export function describeSections({main, sections}: Choice): string {
    return sections.map((section) => `${section === main ? "Section" : "lab"} ${section.sequence}`).join(" + ");
}

export const seatsLeft = ({sections}: Choice) => Math.min(...sections.map(({seats_available}) => seats_available));

export const describeSeats = (choice: Choice) => seatsLeft(choice) > 0 ? `${plural(seatsLeft(choice), "seat")} left` : "Full";
