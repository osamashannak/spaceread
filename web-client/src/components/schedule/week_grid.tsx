import type {CSSProperties, ReactNode} from "react";
import styles from "../../styles/components/schedule/week_grid.module.scss";
import colors from "../../styles/components/schedule/colors.module.scss";
import Emoji from "./emoji.tsx";
import {timesOf} from "../../lib/schedule/changes.ts";
import type {Choice} from "../../lib/schedule/choices.ts";
import {courseColors, DAY_NAMES, formatTime, shortDay} from "../../lib/schedule/format.ts";
import type {Schedule} from "../../lib/schedule/planner.ts";

const WEEKDAYS = [1, 2, 3, 4, 5];
const HOUR_HEIGHT = 44;
// Every week covers at least these hours, so classes that stay don't shift when another one moves.
const FIRST_HOUR = 8;
const LAST_HOUR = 17;
// Courses move one after another, but never keep a student waiting.
const MOVE_DELAY = 280;
const LONGEST_DELAY = 900;

type WeekGridProps = {
    schedule: Schedule;
    titles: Map<string, string>;
    /** The schedule this one replaces, to show what moved and from where. */
    previous?: Schedule;
    onSelect: (course: string) => void;
};

/** A week at a glance. */
export default function WeekGrid({schedule, titles, previous, onSelect}: WeekGridProps) {
    const classes = schedule.choices.flatMap((choice) => choice.classes);
    if (!classes.length) {
        return null;
    }
    const days = Array.from(new Set([...WEEKDAYS, ...classes.map(({day}) => day)])).sort();
    const firstHour = Math.min(FIRST_HOUR, ...classes.map(({start}) => Math.floor(start / 60)));
    const lastHour = Math.max(LAST_HOUR, ...classes.map(({end}) => Math.ceil(end / 60)));
    const place = ({day, start, end}: Choice["classes"][number], delay: number) => ({
        "--column": days.indexOf(day),
        "--top": `${(start / 60 - firstHour) * HOUR_HEIGHT}px`,
        "--delay": `${delay}ms`,
        "--title-lines": isShort({start, end}) ? 1 : 2,
        height: (end - start) / 60 * HOUR_HEIGHT - 2,
    } as CSSProperties);

    const colorOf = courseColors(schedule.choices.map(({course}) => course));
    const before = new Map(previous?.choices.map((choice) => [choice.course, choice]));
    const moved = schedule.choices.filter((choice) => {
        const old = before.get(choice.course);
        return old && timesOf(old) !== timesOf(choice);
    });
    const delayOf = (choice: Choice) => Math.max(0, moved.indexOf(choice)) * Math.min(MOVE_DELAY, LONGEST_DELAY / moved.length);

    return (
        <Week firstHour={firstHour} lastHour={lastHour} label="Your week" online={classes.some(({onCampus}) => !onCampus)} days={days.map((day) => {
            const today = classes.filter((slot) => slot.day === day);
            return {day, state: !today.length ? "Free" : today.some(({onCampus}) => onCampus) ? "Campus" : "Online"};
        })}>
            {moved.flatMap((choice) => before.get(choice.course)!.classes.map((slot, i) => (
                <div key={`from ${choice.course} ${i} ${timesOf(choice)}`} className={`${styles.block} ${styles.trace}`} style={place(slot, delayOf(choice))}>
                    <div className={`${styles.card} ${colors.course}`} data-color={colorOf.get(choice.course)}/>
                </div>
            )))}
            {schedule.choices.flatMap((choice, index) => {
                const animation = !previous ? styles.appear : moved.includes(choice) ? styles.land : "";
                // Classes keep their key when they move, so they slide to the new time.
                return [...choice.classes].sort((a, b) => a.day - b.day || a.start - b.start).map((slot, i) => (
                    <div key={`${choice.course} ${i}`} className={styles.block} style={place(slot, previous ? delayOf(choice) : index * 80)}>
                        <button key={timesOf(choice)} type="button" data-color={colorOf.get(choice.course)} onClick={() => onSelect(choice.course)}
                                className={`${styles.card} ${colors.course} ${slot.onCampus ? "" : styles.online} ${animation}`}
                                aria-label={`${titles.get(choice.course) ?? choice.course}, ${DAY_NAMES[slot.day]} ${formatTime(slot.start)} to ${formatTime(slot.end)}`}>
                            <strong className={styles.code}>{choice.course}</strong>
                            <strong className={styles.title}>{titles.get(choice.course) ?? choice.course}</strong>
                            <span>{clock(slot.start)} <span className={styles.end} data-short={isShort(slot)}>to {clock(slot.end)}</span></span>
                        </button>
                    </div>
                ));
            })}
        </Week>
    );
}

/** An empty week with classes looking for their place, while the real ones load. */
export function WeekGridLoading() {
    return (
        <Week days={WEEKDAYS.map((day) => ({day}))} firstHour={FIRST_HOUR} lastHour={LAST_HOUR} label="Building your schedule">
            {[0, 1, 2, 3].map((index) => (
                <div key={index} className={`${styles.block} ${styles.searching}`} style={{"--delay": `${index * -600}ms`, height: 53} as CSSProperties}>
                    <div className={`${styles.card} ${colors.course}`} data-color={index}/>
                </div>
            ))}
        </Week>
    );
}

type WeekProps = {
    days: {day: number; state?: "Campus" | "Online" | "Free"}[];
    firstHour: number;
    lastHour: number;
    label: string;
    /** Whether to explain what an online class looks like. */
    online?: boolean;
    children: ReactNode;
};

function Week({days, firstHour, lastHour, label, online, children}: WeekProps) {
    const hours = Array.from({length: lastHour - firstHour}, (_, i) => firstHour + i);
    return (
        <div className={styles.grid} role="group" aria-label={label} style={{"--days": days.length} as CSSProperties}>
            <div className={styles.days}>
                {days.map(({day, state}) => (
                    <div key={day}>
                        <strong>{shortDay(day)}</strong>
                        {state && <span key={state} data-state={state}>{state}</span>}
                    </div>
                ))}
            </div>
            <div className={styles.body} style={{height: hours.length * HOUR_HEIGHT, backgroundSize: `100% ${HOUR_HEIGHT}px`}}>
                {hours.map((hour, i) => (
                    <span key={hour} className={styles.hour} style={{top: i * HOUR_HEIGHT}}>{formatTime(hour * 60).replace(":00", "")}</span>
                ))}
                {days.map(({day, state}, i) => state === "Free" && (
                    <div key={day} className={styles.free} style={{"--column": i} as CSSProperties}><Emoji code="1f60e" size={26}/></div>
                ))}
                {children}
            </div>
            {online && <p className={styles.legend}>Online</p>}
        </div>
    );
}

/** Whether a class is too short to fit everything about it. */
const isShort = ({start, end}: {start: number; end: number}) => end - start < 70;

/** The hours on the side already say morning or afternoon. */
const clock = (minutes: number) => formatTime(minutes).replace(/ [AP]M/, "");
