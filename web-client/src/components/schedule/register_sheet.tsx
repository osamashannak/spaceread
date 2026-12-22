import styles from "../../styles/components/schedule/sheet.module.scss";
import colors from "../../styles/components/schedule/colors.module.scss";
import Sheet from "./sheet.tsx";
import type {Choice} from "../../lib/schedule/choices.ts";
import {describeMeetings, describeSeats, describeSections, formatProfessor, inWeekOrder, seatsLeft} from "../../lib/schedule/format.ts";
import type {Schedule} from "../../lib/schedule/planner.ts";

const FEW_SEATS = 5;

type RegisterSheetProps = {
    schedule: Schedule;
    colorOf: Record<string, number>;
    closing: boolean;
    onClose: () => void;
};

/** What to do in UAEU's registration, with everything that has to be looked up there. */
export default function RegisterSheet({schedule, colorOf, closing, onClose}: RegisterSheetProps) {
    return (
        <Sheet title="Ready to register?" closing={closing} onClose={onClose}>
            <p>
                In UAEU registration: <strong>Plans</strong>, then <strong>View Sections</strong>, add these, and <strong>Submit</strong>.
            </p>
            <ol className={styles.register}>
                {inWeekOrder(schedule.choices).map((choice) => {
                    const backup = schedule.backups[choice.course];
                    return (
                        <li key={choice.course} className={colors.course} data-color={colorOf[choice.course]}>
                            <strong>{choice.course}</strong>
                            <span>{describeSections(choice)}</span>
                            <span>CRN {choice.sections.map(({crn}) => crn).join(" + ")}</span>
                            <span className={seatsLeft(choice) <= FEW_SEATS ? styles.few : ""}>{describeSeats(choice)}</span>
                            {backup && <p>If it's full: {describeBackup(backup)}</p>}
                        </li>
                    );
                })}
            </ol>
        </Sheet>
    );
}

function describeBackup(choice: Choice): string {
    const {main, sections} = choice;
    const teacher = main.instructors.find(({is_primary}) => is_primary) ?? main.instructors[0];
    return [
        describeSections(choice).toLowerCase(),
        `CRN ${sections.map(({crn}) => crn).join(" + ")}`,
        ...sections.flatMap(describeMeetings).map(({days, times}) => `${days} ${times}`),
        teacher && formatProfessor(teacher.name),
    ].filter(Boolean).join(" · ");
}
