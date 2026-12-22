import {useState} from "react";
import styles from "../../styles/components/schedule/improvements.module.scss";
import AnimatedNumber from "./animated_number.tsx";
import Collapse from "./collapse.tsx";
import Emoji from "./emoji.tsx";
import {DAY_NAMES, shortDay} from "../../lib/schedule/format.ts";
import type {Schedule} from "../../lib/schedule/planner.ts";
import type {Preferences} from "../../lib/schedule/search.ts";

type ImprovementsProps = {
    /** Missing while there is no week to improve. */
    schedule: Schedule | undefined;
    /** Whether there is only one week, so nothing can change. */
    fixed: boolean;
    /** The weekdays that can be kept free. */
    daysOff: number[];
    preferences: Preferences;
    onChange: (preferences: Preferences) => void;
};

/** What can be better about the week. Each one shows how the week does now, and improves it when tapped. */
export default function Improvements({schedule, fixed, daysOff, preferences, onChange}: ImprovementsProps) {
    const [picking, setPicking] = useState(false);
    const [refused, setRefused] = useState<number>();
    const {dayOff} = preferences;
    const disabled = !schedule || fixed;
    // Either the day that was just tapped, or one that worked until the courses changed.
    const impossible = schedule && [refused, dayOff].find((day) => day !== undefined && !daysOff.includes(day));

    const change = (next: Preferences) => {
        setRefused(undefined);
        onChange(next);
    };
    const pickDay = (day: number) => {
        if (day !== dayOff && !daysOff.includes(day)) {
            setRefused(day);
            return;
        }
        setPicking(false);
        change({...preferences, dayOff: day === dayOff ? undefined : day});
    };

    const {earlyStarts = 0, days = [], waiting = 0, averageScore = null} = schedule ?? {};
    const tiles = [
        {name: "avoidEarly", label: "Sleep in", emoji: "1f634", good: !earlyStarts, value: <><AnimatedNumber value={earlyStarts}/> early</>},
        {name: "bestProfessors", label: "Best profs", emoji: "2b50", good: (averageScore ?? 0) >= 4,
            value: averageScore === null ? "No ★" : <><AnimatedNumber value={averageScore} decimals={1}/> ★</>},
        {name: "fewerDays", label: "Fewer days", emoji: "1f3d6", good: days.length <= 3, value: <><AnimatedNumber value={days.length}/> {days.length === 1 ? "day" : "days"}</>},
        {name: "shortGaps", label: "Less waiting", emoji: "23f3", good: waiting < 2, value: <><AnimatedNumber value={Math.round(waiting)}/>h wait</>},
    ] as const;

    return (
        <>
            <div className={styles.tiles} role="group" aria-label="Improve your week">
                {tiles.map(({name, label, emoji, good, value}) => (
                    <button key={name} type="button" disabled={disabled} aria-pressed={!disabled && Boolean(preferences[name])}
                            onClick={() => change({...preferences, [name]: !preferences[name]})}>
                        <Emoji code={emoji} size={24}/>
                        <strong>{label}</strong>
                        <span data-good={schedule && good}>{schedule ? value : "–"}</span>
                    </button>
                ))}
                <button type="button" disabled={disabled} data-active={!disabled && dayOff !== undefined} aria-expanded={picking}
                        onClick={() => {
                            setRefused(undefined);
                            setPicking(!picking);
                        }}>
                    <Emoji code="1f6cb" size={24}/>
                    <strong>Day off</strong>
                    <span data-good={schedule && dayOff !== undefined && daysOff.includes(dayOff)}>{!schedule ? "–" : dayOff === undefined ? "Pick" : shortDay(dayOff)}</span>
                </button>
            </div>
            <Collapse open={picking && !disabled}>
                <div className={styles.days} role="group" aria-label="Day off">
                    {[1, 2, 3, 4, 5].map((day) => {
                        const possible = daysOff.includes(day);
                        return (
                            <button key={day} type="button" aria-label={possible ? DAY_NAMES[day] : `${DAY_NAMES[day]}, can't be free`}
                                    aria-pressed={dayOff === day} data-possible={possible} onClick={() => pickDay(day)}>{shortDay(day)}</button>
                        );
                    })}
                </div>
            </Collapse>
            <Collapse open={impossible !== undefined}>
                <p className={styles.refused} role="status"><Emoji code="1f6ab" size={20}/>{DAY_NAMES[impossible ?? 0]} can't be free with these courses.</p>
            </Collapse>
        </>
    );
}
