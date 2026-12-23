import type {Ref} from "react";
import styles from "../../styles/components/schedule/dock.module.scss";
import colors from "../../styles/components/schedule/colors.module.scss";
import Emoji from "./emoji.tsx";
import Icon from "./icon.tsx";

type DockProps = {
    addRef: Ref<HTMLButtonElement>;
    selected: string[];
    colorOf: Record<string, number>;
    /** Whether courses are being added right now. */
    adding: boolean;
    filling: boolean;
    /** How many credit hours are still missing. */
    left: number;
    /** What the big button does: nothing while there is no week to work with. */
    action: "fill" | "improve" | "register" | null;
    onAdd: () => void;
    onRemove: (course: string) => void;
    onFill: () => void;
    onImprove: () => void;
    onRegister: () => void;
};

/** The courses in the week, always at hand, with the next thing to do. */
export default function Dock({addRef, selected, colorOf, adding, filling, left, action, onAdd, onRemove, onFill, onImprove, onRegister}: DockProps) {
    return (
        <div className={styles.dock}>
            <div className={styles.courses}>
                <button ref={addRef} type="button" className={styles.add} aria-expanded={adding} onClick={onAdd}><Icon name="plus"/>Add</button>
                <ul aria-label="Your courses">
                    {selected.map((tag) => (
                        <li key={tag}>
                            <button type="button" className={colors.course} data-color={colorOf[tag]} aria-label={`Remove ${tag}`} onClick={() => onRemove(tag)}>
                                {tag}<Icon name="close" size={12}/>
                            </button>
                        </li>
                    ))}
                </ul>
            </div>
            {(action || filling) && (
                <div className={styles.actions}>
                    {action === "register" ? (
                        <button type="button" className={styles.main} data-done="true" onClick={onRegister}>I'm happy, register</button>
                    ) : (
                        <button type="button" className={styles.main} data-busy={filling} disabled={filling} onClick={action === "improve" ? onImprove : onFill}>
                            <Emoji code="1fa84" size={24}/>{filling ? "Finding courses…" : action === "improve" ? "Improve it all" : selected.length ? `Fill the other ${left}` : "Fill it for me"}
                        </button>
                    )}
                    {action !== "register" && selected.length > 0 && !filling && <button type="button" className={styles.second} onClick={onRegister}>Register</button>}
                </div>
            )}
        </div>
    );
}
