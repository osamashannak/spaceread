import styles from "../../styles/components/schedule/sheet.module.scss";
import colors from "../../styles/components/schedule/colors.module.scss";
import Sheet from "./sheet.tsx";
import type {Choice} from "../../lib/schedule/choices.ts";
import {describeMeetings, describeSeats, describeSections, formatProfessor, inWeekOrder, plural, seatsLeft} from "../../lib/schedule/format.ts";
import type {Schedule} from "../../lib/schedule/planner.ts";

const FEW_SEATS = 5;

type RegisterSheetProps = {
    schedule: Schedule;
    colorOf: Record<string, number>;
    updatedAt: string;
    onClose: () => void;
};

/** What to do in UAEU's registration, with everything that has to be looked up there. */
export default function RegisterSheet({schedule, colorOf, updatedAt, onClose}: RegisterSheetProps) {
    return (
        <Sheet title="Ready to register?" onClose={onClose}>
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
            <p className={styles.muted}>
                Seats and times were copied from UAEU {describeAge(updatedAt)}. Check your degree plan and prerequisites before you register.
            </p>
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

function describeAge(updatedAt: string): string {
    const minutes = Math.max(0, Math.round((Date.now() - new Date(updatedAt).getTime()) / 60_000));
    if (minutes < 60) {
        return minutes < 2 ? "just now" : `${minutes} minutes ago`;
    }
    const hours = Math.round(minutes / 60);
    return hours < 48 ? `${plural(hours, "hour")} ago` : `${Math.round(hours / 24)} days ago`;
}
