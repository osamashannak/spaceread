import {useState} from "react";
import styles from "../../styles/components/schedule/sheet.module.scss";
import colors from "../../styles/components/schedule/colors.module.scss";
import Collapse from "./collapse.tsx";
import Emoji from "./emoji.tsx";
import Sheet from "./sheet.tsx";
import type {Choice} from "../../lib/schedule/choices.ts";
import {describeMeetings, describeSeats, formatProfessor, inWeekOrder, seatsLeft} from "../../lib/schedule/format.ts";
import type {Schedule} from "../../lib/schedule/planner.ts";

const FEW_SEATS = 5;

type RegisterSheetProps = {
    schedule: Schedule;
    titles: Map<string, string>;
    colorOf: Record<string, number>;
    /** CRNs that are ticked off. */
    added: string[];
    onAdded: (added: string[]) => void;
    closing: boolean;
    onClose: () => void;
};

/** A checklist to follow in UAEU's registration, which goes by section numbers. */
export default function RegisterSheet({schedule, titles, colorOf, added, onAdded, closing, onClose}: RegisterSheetProps) {
    const [showBackups, setShowBackups] = useState(false);
    const choices = inWeekOrder(schedule.choices);
    const isAdded = ({main}: Choice) => added.includes(main.crn);
    const done = choices.every(isAdded);

    return (
        <Sheet title={done ? "Now press Submit" : "Add these at UAEU"} closing={closing} onClose={onClose}>
            {done ? (
                <p className={styles.guide}>
                    <Emoji code="1f389" size={18}/> That's every course. Submit them in UAEU registration and you're done.
                </p>
            ) : (
                <ol className={styles.guide}>
                    <li>All of these must be in your <strong>Degree Works</strong> plan. To change it, ask your advisor to unlock it, then lock it again.</li>
                    <li>Once it's <strong>locked</strong>, open <strong>Plans</strong> in registration, then <strong>View Sections</strong>. Tick each one off as you add it.</li>
                </ol>
            )}
            <ul className={styles.register}>
                {choices.map((choice) => {
                    const {course, main} = choice;
                    const ticked = isAdded(choice);
                    const backup = schedule.backups[course];
                    return (
                        <li key={course} className={colors.course} data-color={colorOf[course]} data-ticked={ticked}>
                            <button type="button" className={styles.course} role="checkbox" aria-checked={ticked}
                                    onClick={() => onAdded(ticked ? added.filter((crn) => crn !== main.crn) : [...added, main.crn])}>
                                <span className={styles.tick} aria-hidden="true">✓</span>
                                <span className={styles.name}>
                                    <strong>{course}</strong>
                                    <span>{titles.get(course) ?? main.title}</span>
                                    {!ticked && seatsLeft(choice) <= FEW_SEATS && <span className={styles.few}>{describeSeats(choice)}</span>}
                                </span>
                                <span className={styles.section}>Section <strong>{sectionsOf(choice)}</strong></span>
                            </button>
                            {backup && (
                                <Collapse open={showBackups && !ticked}>
                                    <p className={styles.backup}>Try <strong>section {sectionsOf(backup)}</strong>{describeBackup(backup)}</p>
                                </Collapse>
                            )}
                        </li>
                    );
                })}
            </ul>
            {choices.some((choice) => !isAdded(choice) && schedule.backups[choice.course]) && (
                <button type="button" className={styles.cantGetIn} aria-expanded={showBackups} onClick={() => setShowBackups(!showBackups)}>
                    {showBackups ? "Hide the other sections" : "Can't get into one?"}
                </button>
            )}
        </Sheet>
    );
}

/** Such as "01", or "01 + lab 51" when they have to be added together. */
const sectionsOf = ({main, sections}: Choice) => sections.map((section) => `${section === main ? "" : "lab "}${section.sequence}`).join(" + ");

function describeBackup({main, sections}: Choice): string {
    const teacher = main.instructors.find(({is_primary}) => is_primary) ?? main.instructors[0];
    return `, ${sections.flatMap(describeMeetings).map(({days, times}) => `${days} ${times}`).join(" and ")}${teacher ? ` with ${formatProfessor(teacher.name)}` : ""}`;
}
