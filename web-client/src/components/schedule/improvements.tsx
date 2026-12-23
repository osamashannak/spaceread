import styles from "../../styles/components/schedule/improvements.module.scss";
import AnimatedNumber from "./animated_number.tsx";
import Emoji from "./emoji.tsx";
import Icon from "./icon.tsx";
import {shortDay} from "../../lib/schedule/format.ts";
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
    /** Whether the student is choosing a day off in the week. */
    picking: boolean;
    onPicking: (picking: boolean) => void;
    onChange: (preferences: Preferences) => void;
};

/** What can be better about the week. Each one shows how the week does now, and improves it when tapped. */
export default function Improvements({schedule, fixed, daysOff, preferences, picking, onPicking, onChange}: ImprovementsProps) {
    const {dayOff} = preferences;
    const disabled = !schedule || fixed;
    const {earlyStarts = 0, days = [], waiting = 0, averageScore = null} = schedule ?? {};
    const buttons = [
        {name: "avoidEarly", label: "Sleep in", emoji: "1f634", good: !earlyStarts, value: <><AnimatedNumber value={earlyStarts}/> early</>},
        {name: "bestProfessors", label: "Best profs", emoji: "2b50", good: (averageScore ?? 0) >= 4,
            value: averageScore === null ? "No ★" : <><AnimatedNumber value={averageScore} decimals={1}/> ★</>},
        {name: "fewerDays", label: "Fewer days", emoji: "1f3d6", good: days.length <= 3, value: <><AnimatedNumber value={days.length}/> {days.length === 1 ? "day" : "days"}</>},
        {name: "shortGaps", label: "Fewer gaps", emoji: "23f3", good: waiting < 2, value: <><AnimatedNumber value={Math.round(waiting)}/>h wait</>},
    ] as const;

    return (
        <div className={styles.improvements} role="group" aria-label="Improve your week">
            {buttons.map(({name, label, emoji, good, value}) => (
                <button key={name} type="button" disabled={disabled} data-good={schedule && good} aria-pressed={!disabled && Boolean(preferences[name])}
                        onClick={() => {
                            onPicking(false);
                            onChange({...preferences, [name]: !preferences[name]});
                        }}>
                    <span className={styles.face}><Emoji code={emoji} size={28}/><Icon name="check" size={12}/></span>
                    <strong>{label}</strong>
                    <small>{schedule ? value : "–"}</small>
                </button>
            ))}
            <button type="button" disabled={disabled} data-good={schedule && dayOff !== undefined && daysOff.includes(dayOff)}
                    data-active={!disabled && dayOff !== undefined} aria-expanded={picking} onClick={() => onPicking(!picking)}>
                <span className={styles.face}><Emoji code="1f6cb" size={28}/><Icon name="check" size={12}/></span>
                <strong>Day off</strong>
                <small>{!schedule ? "–" : picking ? "Tap a day" : dayOff === undefined ? "Pick" : shortDay(dayOff)}</small>
            </button>
        </div>
    );
}
