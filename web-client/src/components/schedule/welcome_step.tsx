import {Link} from "react-router-dom";
import styles from "../../styles/pages/schedule_maker.module.scss";
import DemoWeek from "./demo_week.tsx";
import Emoji from "./emoji.tsx";

const STEPS = [
    {text: "Say what you study", emoji: "1f393"},
    {text: "Pick your courses", emoji: "1f4da"},
    {text: "Make your week better", emoji: "1fa84"},
];

/** Shows what the planner does before asking anything. */
export default function WelcomeStep({onNext}: {onNext: () => void}) {
    return (
        <section className={`${styles.panel} ${styles.welcome}`}>
            <div className={styles.lead}>
                <h2>Your next semester, sorted</h2>
                <p className={styles.intro}>
                    Pick your courses and we'll find class times that fit together. Start early, so your advisor has time to update your plan.
                </p>
            </div>
            <div className={styles.body}>
                <DemoWeek/>
                <ol className={styles.steps}>
                    {STEPS.map(({text, emoji}) => <li key={text}><Emoji code={emoji} size={28}/>{text}</li>)}
                </ol>
            </div>

            <div className={styles.tray}>
                <button type="button" className={styles.primaryButton} onClick={onNext}>Build my schedule</button>
            </div>
            {/* The rest of the site has this next to the page, where the week needs the space. */}
            <div className={styles.about} role="contentinfo">
                <p>Made by students. Not affiliated with any university. Emojis by <a href="https://github.com/jdecked/twemoji" target="_blank" rel="noreferrer">Twemoji</a>.</p>
                <p>
                    <a href="https://instagram.com/uaeu.space" target="_blank" rel="noreferrer">Instagram</a>
                    <Link to="/terms-of-service">Terms</Link>
                    <Link to="/privacy">Privacy</Link>
                </p>
            </div>
        </section>
    );
}
