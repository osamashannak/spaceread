import {useEffect, useMemo, useState, type CSSProperties} from "react";
import styles from "../../styles/components/schedule/week_grid.module.scss";
import colors from "../../styles/components/schedule/colors.module.scss";
import Emoji from "./emoji.tsx";
import {timesOf} from "../../lib/schedule/changes.ts";
import type {Choice, Slot} from "../../lib/schedule/choices.ts";
import {buildingOf, DAY_NAMES, formatTime, isCoEd, roomOf, shortDay} from "../../lib/schedule/format.ts";
import type {Schedule} from "../../lib/schedule/planner.ts";

const WEEKDAYS = [1, 2, 3, 4, 5];
// Every week covers at least these hours, so classes that stay don't shift when another one moves.
const FIRST_HOUR = 8;
const LAST_HOUR = 17;
// As long as the fade in week_grid.module.scss.
const FADE_OUT = 200;

interface Block {
    /** Stays the same when a class moves, so it slides to its new time. */
    key: string;
    choice: Choice;
    slot: Slot;
    color: number;
}

type WeekGridProps = {
    /** Missing while there is nothing to show yet. */
    schedule: Schedule | undefined;
    /** The schedule this one replaces, to keep the classes that move on top. */
    previous: Schedule | undefined;
    /** Shows classes looking for their place while the real ones load. */
    searching: boolean;
    titles: Map<string, string>;
    colorOf: Record<string, number>;
    /** Turns the days into buttons, to choose one to keep free. */
    dayPicker: {possible: number[]; current: number | undefined; onPick: (day: number) => void} | null;
    onSelect: (choice: Choice) => void;
};

/** A week at a glance. */
export default function WeekGrid({schedule, previous, searching, titles, colorOf, dayPicker, onSelect}: WeekGridProps) {
    const blocks = useMemo<Block[]>(() => (schedule?.choices ?? []).flatMap((choice) => [...choice.classes]
        .sort((a, b) => a.day - b.day || a.start - b.start)
        .map((slot, i) => ({key: `${choice.course} ${i}`, choice, slot, color: colorOf[choice.course]}))), [schedule, colorOf]);

    // Classes that were just removed stay for a moment to fade out.
    const [shown, setShown] = useState(blocks);
    const [leaving, setLeaving] = useState<Block[]>([]);
    if (shown !== blocks) {
        const keys = new Set(blocks.map(({key}) => key));
        setShown(blocks);
        setLeaving([...leaving, ...shown].filter(({key}) => !keys.has(key)));
    }
    useEffect(() => {
        if (leaving.length) {
            const timer = setTimeout(() => setLeaving([]), FADE_OUT);
            return () => clearTimeout(timer);
        }
    }, [leaving]);

    if (schedule && !blocks.length && !leaving.length) {
        return null;
    }
    const days = Array.from(new Set([...WEEKDAYS, ...blocks.map(({slot}) => slot.day)])).sort();
    const firstHour = Math.min(FIRST_HOUR, ...blocks.map(({slot}) => Math.floor(slot.start / 60)));
    const lastHour = Math.max(LAST_HOUR, ...blocks.map(({slot}) => Math.ceil(slot.end / 60)));
    const before = new Map(previous?.choices.map((choice) => [choice.course, timesOf(choice)]));

    return (
        <div className={styles.grid} role="group" aria-label="Your week" style={{"--days": days.length, "--hours": lastHour - firstHour} as CSSProperties}>
            <div className={styles.days}>
                {days.map((day) => dayPicker && WEEKDAYS.includes(day) ? (
                    <button key={day} type="button" aria-label={dayPicker.possible.includes(day) ? DAY_NAMES[day] : `${DAY_NAMES[day]}, can't be free`}
                            aria-pressed={dayPicker.current === day} data-possible={dayPicker.possible.includes(day)} onClick={() => dayPicker.onPick(day)}>
                        {shortDay(day)}
                    </button>
                ) : <strong key={day}>{shortDay(day)}</strong>)}
            </div>
            <div className={styles.body}>
                {Array.from({length: lastHour - firstHour}, (_, i) => (
                    <span key={firstHour + i} className={styles.hour} style={{"--start": i} as CSSProperties}>
                        {formatTime((firstHour + i) * 60).replace(":00", "")}
                    </span>
                ))}
                {days.map((day, i) => {
                    const free = blocks.length > 0 && !blocks.some(({slot}) => slot.day === day);
                    return (
                        <div key={day} className={styles.free} style={{"--column": i} as CSSProperties} data-free={free}>
                            <Emoji code="1f60e" label={free ? `${DAY_NAMES[day]} is free` : ""} size={26}/>
                        </div>
                    );
                })}
                {/* Always in the same order, since moving an element in the page cuts its animation short. */}
                {[...blocks, ...leaving].sort((a, b) => a.key.localeCompare(b.key)).map((block, i) => (
                    <ClassBlock key={block.key} block={block} title={titles.get(block.choice.course) ?? block.choice.course}
                                column={days.indexOf(block.slot.day)} firstHour={firstHour} leaving={leaving.includes(block)}
                                moving={before.has(block.choice.course) && before.get(block.choice.course) !== timesOf(block.choice)}
                                delay={before.size ? 120 : i * 35} onSelect={() => onSelect(block.choice)}/>
                ))}
                {searching && [0, 1, 2, 3].map((index) => (
                    <div key={index} className={`${styles.block} ${styles.searching}`} style={{"--delay": `${index * -700}ms`, "--length": 1.25} as CSSProperties}>
                        <div className={`${styles.card} ${colors.course}`} data-color={index}/>
                    </div>
                ))}
            </div>
        </div>
    );
}

type ClassBlockProps = {
    block: Block;
    title: string;
    column: number;
    firstHour: number;
    leaving: boolean;
    moving: boolean;
    /** How long to wait before showing up. */
    delay: number;
    onSelect: () => void;
};

function ClassBlock({block: {choice, slot, color}, title, column, firstHour, leaving, moving, delay, onSelect}: ClassBlockProps) {
    // Only matters when the class shows up. Changing it later would play that again.
    const [appearAfter] = useState(delay);
    const {day, start, end} = slot;
    const place = [slot.onCampus ? buildingOf(roomOf(choice, slot)) : "Online", isCoEd(choice) && "Co-ed"].filter(Boolean).join(" · ");
    return (
        <div className={styles.block} data-leaving={leaving || undefined} data-moving={moving || undefined} style={{
            "--column": column,
            "--start": start / 60 - firstHour,
            "--length": (end - start) / 60,
            "--delay": `${appearAfter}ms`,
        } as CSSProperties}>
            <button type="button" data-color={color} disabled={leaving} onClick={onSelect}
                    className={`${styles.card} ${colors.course} ${slot.onCampus ? "" : styles.online}`}
                    aria-label={[title, `${DAY_NAMES[day]} ${formatTime(start)} to ${formatTime(end)}`, place].filter(Boolean).join(", ")}>
                <strong className={styles.code}>{choice.course}</strong>
                <strong className={styles.title}>{title}</strong>
                <span>{clock(start)} <span className={styles.end}>to {clock(end)}</span></span>
                <span className={styles.details}>
                    {choice.score !== null && <span className={styles.score}>★ {choice.score.toFixed(1)}</span>}
                    {place && <span className={styles.place}>{place}</span>}
                </span>
            </button>
        </div>
    );
}

/** The hours on the side already say morning or afternoon. */
const clock = (minutes: number) => formatTime(minutes).replace(/ [AP]M/, "");
