import {useEffect, useState, type CSSProperties} from "react";
import styles from "../../styles/components/schedule/demo_week.module.scss";
import colors from "../../styles/components/schedule/colors.module.scss";
import Emoji from "./emoji.tsx";
import {shortDay} from "../../lib/schedule/format.ts";

const FIRST_HOUR = 8;
const IMPROVEMENTS = [
    {label: "Sleep in", emoji: "1f634"},
    {label: "Less waiting", emoji: "23f3"},
    {label: "Day off", emoji: "1f6cb"},
];
// Where each class is, as [weekday, hour]: at first, and after each improvement.
const CLASSES = [
    {color: 0, places: [[1, 8], [1, 10], [1, 10], [1, 10]]},
    {color: 0, places: [[3, 8], [3, 10], [3, 10], [3, 10]]},
    {color: 2, places: [[2, 8], [2, 10], [2, 10], [2, 10]]},
    {color: 2, places: [[4, 8], [4, 10], [4, 10], [4, 10]]},
    {color: 3, places: [[1, 14.5], [1, 14.5], [1, 11.5], [1, 11.5]]},
    {color: 3, places: [[3, 14.5], [3, 14.5], [3, 11.5], [3, 11.5]]},
    {color: 1, places: [[2, 13.5], [2, 13.5], [2, 11.5], [2, 11.5]]},
    {color: 1, places: [[5, 13], [5, 13], [5, 11.5], [4, 11.5]]},
];
const LAST = IMPROVEMENTS.length;
const PAUSE = 1700;
const LONG_PAUSE = 4500;

/** Shows what the planner does: a messy week that gets better one step at a time. */
export default function DemoWeek() {
    const [still] = useState(() => window.matchMedia("(prefers-reduced-motion: reduce)").matches);
    const [scene, setScene] = useState(still ? LAST : 0);

    useEffect(() => {
        if (!still) {
            const timer = setTimeout(() => setScene(scene === LAST ? 0 : scene + 1), scene === LAST ? LONG_PAUSE : PAUSE);
            return () => clearTimeout(timer);
        }
    }, [scene, still]);

    return (
        <div className={styles.demo} aria-hidden="true">
            <div className={styles.improvements}>
                {IMPROVEMENTS.map(({label, emoji}, i) => (
                    <span key={label} data-on={scene > i}><Emoji code={emoji} size={18}/>{label}</span>
                ))}
            </div>
            <div className={styles.week}>
                {[1, 2, 3, 4, 5].map((day) => (
                    <div key={day} className={styles.day} data-free={day === 5 && scene === LAST}>
                        <strong>{shortDay(day)}</strong>
                        <span>{day === 5 && <Emoji code="1f60e" size={26}/>}</span>
                    </div>
                ))}
                {CLASSES.map(({color, places}, i) => {
                    const [day, hour] = places[scene];
                    return (
                        <span key={i} className={styles.class} style={{"--day": day - 1, "--start": hour - FIRST_HOUR} as CSSProperties}>
                            <span className={colors.course} data-color={color}/>
                        </span>
                    );
                })}
            </div>
        </div>
    );
}
