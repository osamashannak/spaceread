import styles from "../../styles/components/schedule/class_list.module.scss";
import colors from "../../styles/components/schedule/colors.module.scss";
import type {Choice} from "../../lib/schedule/choices.ts";
import {courseColors, describeMeetings, formatProfessor, inWeekOrder, plural} from "../../lib/schedule/format.ts";
import type {Schedule} from "../../lib/schedule/planner.ts";

const FEW_SEATS = 5;

/** What to do in UAEU's registration, with everything that has to be looked up there. */
export default function RegisterList({schedule, updatedAt}: {schedule: Schedule; updatedAt: string}) {
    const colorOf = courseColors(schedule.choices.map(({course}) => course));
    return (
        <section className={styles.register}>
            <h2>Ready to register?</h2>
            <p>
                In UAEU registration: <strong>Plans</strong>, then <strong>View Sections</strong>, add these, and <strong>Submit</strong>.
            </p>
            <ol>
                {inWeekOrder(schedule.choices).map((choice) => {
                    const backup = schedule.backups[choice.course];
                    const seats = Math.min(...choice.sections.map(({seats_available}) => seats_available));
                    return (
                        <li key={choice.course} className={colors.course} data-color={colorOf.get(choice.course)}>
                            <strong>{choice.course}</strong>
                            <span>{describeSections(choice)}</span>
                            <span>CRN {choice.sections.map(({crn}) => crn).join(" + ")}</span>
                            <span className={seats <= FEW_SEATS ? styles.warning : ""}>{seats > 0 ? `${plural(seats, "seat")} left` : "Full"}</span>
                            {backup && <p>If it's full: {describeBackup(backup)}</p>}
                        </li>
                    );
                })}
            </ol>
            <p className={styles.fine}>
                Seats and times were copied from UAEU {describeAge(updatedAt)}. Check your degree plan and prerequisites before you register.
            </p>
        </section>
    );
}

function describeSections({main, sections}: Choice): string {
    return sections.map((section) => `${section === main ? "Section" : "lab"} ${section.sequence}`).join(" + ");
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
