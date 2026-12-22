import styles from "../../styles/components/schedule/credit_goal.module.scss";
import AnimatedNumber from "./animated_number.tsx";
import Emoji from "./emoji.tsx";
import {creditLoadNote} from "../../lib/schedule/eligibility.ts";

// Most courses are 3 credits, so that is one course at a time. UAEU's limit is 22.
const STEP = 3;
const LOWEST = 3;
const HIGHEST = 21;

type CreditGoalProps = {
    goal: number;
    /** Credit hours of the courses picked so far. */
    picked: number;
    busy: boolean;
    onGoal: (goal: number) => void;
    onFill: () => void;
};

/** Asks how much to take, then offers to pick the courses. */
export default function CreditGoal({goal, picked, busy, onGoal, onFill}: CreditGoalProps) {
    const load = creditLoadNote(goal);
    const left = goal - picked;

    return (
        <section className={styles.card} aria-label="Credits">
            <div className={styles.picker}>
                <button type="button" aria-label="Fewer credits" disabled={goal <= LOWEST} onClick={() => onGoal(goal - STEP)}>−</button>
                <p aria-live="polite"><strong key={goal}>{goal}</strong> credits</p>
                <button type="button" aria-label="More credits" disabled={goal >= HIGHEST} onClick={() => onGoal(goal + STEP)}>+</button>
            </div>
            <p className={styles.load}>{load && `${load === "below_normal" ? "Under 12" : "Over 19"} usually needs approval`}</p>

            <div className={styles.meter}><span style={{width: `${Math.min(100, picked / goal * 100)}%`}}/></div>

            {left > 0 ? (
                <button type="button" className={styles.fill} data-busy={busy} disabled={busy} onClick={onFill}>
                    <Emoji code="1fa84" size={26}/>
                    {busy ? "Finding courses…" : picked ? `Fill the other ${left} for me` : "Fill it for me"}
                </button>
            ) : (
                <p className={styles.done}>
                    {-left < STEP
                        ? <><Emoji code="1f389" size={24}/> <span><AnimatedNumber value={picked}/> credits, you're set!</span></>
                        : `You picked ${-left} more than that`}
                </p>
            )}
        </section>
    );
}
