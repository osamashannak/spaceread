import {useState} from "react";
import styles from "../../styles/components/schedule/improvements.module.scss";
import AnimatedNumber from "./animated_number.tsx";
import Emoji from "./emoji.tsx";
import {DAY_NAMES, shortDay} from "../../lib/schedule/format.ts";
import type {Schedule} from "../../lib/schedule/planner.ts";
import type {Preferences} from "../../lib/schedule/search.ts";

type ImprovementsProps = {
    schedule: Schedule;
    preferences: Preferences;
    onChange: (preferences: Preferences) => void;
};

/** What can be better about the week. Each one shows how the week does now, and improves it when tapped. */
export default function Improvements({schedule, preferences, onChange}: ImprovementsProps) {
    const [picking, setPicking] = useState(false);
    const {earlyStarts, days, waiting, averageScore} = schedule;
    const {dayOff} = preferences;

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
                    <button key={name} type="button" aria-pressed={Boolean(preferences[name])}
                            onClick={() => onChange({...preferences, [name]: !preferences[name]})}>
                        <Emoji code={emoji} size={24}/>
                        <strong>{label}</strong>
                        <span data-good={good}>{value}</span>
                    </button>
                ))}
                <button type="button" data-active={dayOff !== undefined} aria-expanded={picking} onClick={() => setPicking(!picking)}>
                    <Emoji code="1f6cb" size={24}/>
                    <strong>Day off</strong>
                    <span data-good={dayOff !== undefined && !days.includes(dayOff)}>{dayOff === undefined ? "Pick" : shortDay(dayOff)}</span>
                </button>
            </div>
            {picking && (
                <div className={styles.days} role="group" aria-label="Day off">
                    {[1, 2, 3, 4, 5].map((day) => (
                        <button key={day} type="button" aria-label={DAY_NAMES[day]} aria-pressed={dayOff === day}
                                onClick={() => {
                                    setPicking(false);
                                    onChange({...preferences, dayOff: dayOff === day ? undefined : day});
                                }}>{shortDay(day)}</button>
                    ))}
                </div>
            )}
        </>
    );
}
