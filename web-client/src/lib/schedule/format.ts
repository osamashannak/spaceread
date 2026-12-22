import type {ScheduleSectionAPI} from "../../typed/schedule.ts";
import type {Schedule} from "./planner.ts";
import type {Slot} from "./choices.ts";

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
    return section.meetings.filter(({kind}) => kind === "class").flatMap((meeting) => {
        const {days, start, end} = meeting;
        if (start === null || end === null || !days.length) {
            return [];
        }
        return [{
            days: days.map(shortDay).join(", "),
            times: `${formatTime(start)} – ${formatTime(end)}`,
            room: section.campus === "Online" ? "Online" : [meeting.building, meeting.room].filter(Boolean).join(" "),
        }];
    });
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

/** Sums up a schedule's week, such as "On campus Mon, Wed · 9:30 AM to 3:15 PM". */
export function describeWeek(schedule: Schedule): string {
    const classes = schedule.choices.flatMap((choice) => choice.classes).filter(({onCampus}: Slot) => onCampus);
    if (!classes.length) {
        return "No classes on campus";
    }
    const start = Math.min(...classes.map((slot) => slot.start));
    const end = Math.max(...classes.map((slot) => slot.end));
    return `On campus ${schedule.days.map(shortDay).join(", ")} · ${formatTime(start)} to ${formatTime(end)}`;
}

/** Joins names, such as "A, B and C". */
export function listNames(names: string[], word = "and"): string {
    return names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} ${word} ${names[names.length - 1]}`;
}

export const plural = (count: number, word: string) => `${count.toLocaleString("en")} ${word}${count === 1 ? "" : "s"}`;
