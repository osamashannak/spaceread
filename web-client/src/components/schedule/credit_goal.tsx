import styles from "../../styles/components/schedule/credit_goal.module.scss";
import colors from "../../styles/components/schedule/colors.module.scss";
import AnimatedNumber from "./animated_number.tsx";
import Emoji from "./emoji.tsx";
import Icon from "./icon.tsx";
import {creditLoadNote} from "../../lib/schedule/eligibility.ts";
import {plural} from "../../lib/schedule/format.ts";

// What most courses are worth. Labs are often 1 credit, so any number can be a goal.
const COURSE = 3;
const LOWEST = 3;
// The most that UAEU allows.
const HIGHEST = 22;

type CreditGoalProps = {
    goal: number;
    /** Credit hours of the courses picked so far. */
    picked: number;
    selected: string[];
    colorOf: Record<string, number>;
    /** Whether there is anything left to suggest. */
    canFill: boolean;
    busy: boolean;
    onGoal: (goal: number) => void;
    onFill: () => void;
    onRemove: (course: string) => void;
};

/** Asks how much to take, with a slot for each course. Offers to pick the ones that are missing. */
export default function CreditGoal({goal, picked, selected, colorOf, canFill, busy, onGoal, onFill, onRemove}: CreditGoalProps) {
    const load = creditLoadNote(goal);
    const left = goal - picked;

    return (
        <section className={styles.card} aria-label="Credits">
            <div className={styles.picker}>
                <button type="button" aria-label="Fewer credits" disabled={goal <= LOWEST} onClick={() => onGoal(goal - 1)}><Icon name="minus" size={22}/></button>
                <p aria-live="polite"><strong key={goal}>{goal}</strong> credits</p>
                <button type="button" aria-label="More credits" disabled={goal >= HIGHEST} onClick={() => onGoal(goal + 1)}><Icon name="plus" size={22}/></button>
            </div>
            <p className={styles.load}>{load && `${load === "below_normal" ? "Under 12" : "Over 19"} usually needs approval`}</p>

            <ul className={styles.slots} aria-label="Your courses">
                {selected.map((tag) => (
                    <li key={tag}>
                        <button type="button" className={colors.course} data-color={colorOf[tag]} aria-label={`Remove ${tag}`} onClick={() => onRemove(tag)}>
                            {tag}<Icon name="close" size={12}/>
                        </button>
                    </li>
                ))}
                {Array.from({length: Math.max(0, Math.ceil(left / COURSE))}, (_, i) => <li key={i} aria-hidden="true"/>)}
            </ul>

            {left > 0 && canFill ? (
                <button type="button" className={styles.fill} data-busy={busy} disabled={busy} onClick={onFill}>
                    <Emoji code="1fa84" size={26}/>
                    {busy ? "Finding courses…" : picked ? `Fill the other ${left} for me` : "Fill it for me"}
                </button>
            ) : (
                <p className={styles.done}>
                    {left > 0 ? `${plural(left, "credit")} to go` : -left < COURSE
                        ? <><Emoji code="1f389" size={24}/> <span><AnimatedNumber value={picked}/> credits, you're set!</span></>
                        : `You picked ${-left} more than that`}
                </p>
            )}
        </section>
    );
}
