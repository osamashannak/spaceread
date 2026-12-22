import type {CSSProperties} from "react";
import styles from "../../styles/components/schedule/week_grid.module.scss";
import {timesOf} from "../../lib/schedule/changes.ts";
import {DAY_NAMES, formatTime, shortDay} from "../../lib/schedule/format.ts";
import type {Schedule} from "../../lib/schedule/planner.ts";

const WEEKDAYS = [1, 2, 3, 4, 5];
const HOUR_HEIGHT = 46;

type WeekGridProps = {
    schedule: Schedule;
    /** The schedule this one replaces, so that only the classes that moved stand out. */
    previous?: Schedule;
};

/** A week at a glance. The course list below it has the same details as text. */
export default function WeekGrid({schedule, previous}: WeekGridProps) {
    const classes = schedule.choices.flatMap((choice) => choice.classes);
    if (!classes.length) {
        return null;
    }
    const days = Array.from(new Set([...WEEKDAYS, ...classes.map(({day}) => day)])).sort();
    const firstHour = Math.floor(Math.min(...classes.map(({start}) => start)) / 60);
    const lastHour = Math.ceil(Math.max(...classes.map(({end}) => end)) / 60);
    const hours = Array.from({length: lastHour - firstHour}, (_, i) => firstHour + i);
    const offset = (minutes: number) => (minutes / 60 - firstHour) * HOUR_HEIGHT;
    const before = new Map(previous?.choices.map((choice) => [choice.course, timesOf(choice)]));

    return (
        <Week days={days} hours={hours} label={`Week with classes on ${schedule.days.map((day) => DAY_NAMES[day]).join(", ")}`}>
            {schedule.choices.flatMap((choice, index) => {
                const times = timesOf(choice);
                const animation = !previous ? styles.appear : before.get(choice.course) !== times ? styles.land : "";
                // Classes keep their key when they move, so they slide to the new time.
                return [...choice.classes].sort((a, b) => a.day - b.day || a.start - b.start).map((slot, i) => (
                    <div key={`${choice.course} ${i}`} className={styles.block} style={{
                        "--column": days.indexOf(slot.day), "--order": index,
                        "--top": `${offset(slot.start)}px`, height: offset(slot.end) - offset(slot.start) - 2,
                    } as CSSProperties}>
                        <div key={times} className={`${styles.card} ${animation}`} data-color={index % 8}>
                            <strong>{choice.course}</strong>
                            <span>{formatTime(slot.start).replace(/ [AP]M/, "")}</span>
                            {!slot.onCampus && <span>Online</span>}
                        </div>
                    </div>
                ));
            })}
        </Week>
    );
}

/** An empty week with classes looking for their place, while the real ones load. */
export function WeekGridLoading() {
    return (
        <Week days={WEEKDAYS} hours={[9, 10, 11, 12, 13, 14, 15, 16]} label="Building your schedule">
            {[0, 1, 2, 3].map((index) => (
                <div key={index} className={`${styles.block} ${styles.searching}`} style={{"--order": index, height: 56} as CSSProperties}>
                    <div className={styles.card} data-color={index}/>
                </div>
            ))}
        </Week>
    );
}

function Week({days, hours, label, children}: {days: number[]; hours: number[]; label: string; children: React.ReactNode}) {
    return (
        <div className={styles.grid} role="img" aria-label={label} style={{"--days": days.length} as CSSProperties}>
            <div className={styles.days}>{days.map((day) => <span key={day}>{shortDay(day)}</span>)}</div>
            <div className={styles.body} style={{height: hours.length * HOUR_HEIGHT, backgroundSize: `100% ${HOUR_HEIGHT}px`}}>
                {hours.map((hour, i) => (
                    <span key={hour} className={styles.hour} style={{"--top": `${i * HOUR_HEIGHT}px`} as CSSProperties}>
                        {formatTime(hour * 60).replace(":00", "")}
                    </span>
                ))}
                {children}
            </div>
        </div>
    );
}
