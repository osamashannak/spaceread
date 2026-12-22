import type {CSSProperties} from "react";
import {Link} from "react-router-dom";
import styles from "../../styles/components/schedule/class_list.module.scss";
import colors from "../../styles/components/schedule/colors.module.scss";
import Emoji from "./emoji.tsx";
import {timesOf} from "../../lib/schedule/changes.ts";
import type {Choice} from "../../lib/schedule/choices.ts";
import {classId, courseColors, describeExam, describeMeetings, formatProfessor, inWeekOrder, plural} from "../../lib/schedule/format.ts";
import type {Schedule} from "../../lib/schedule/planner.ts";

type ClassListProps = {
    schedule: Schedule;
    titles: Map<string, string>;
    previous?: Schedule;
    /** The professor to keep for each course. */
    kept: Record<string, string>;
    onKeep: (choice: Choice) => void;
    /** What to know about a course before registering. */
    notes: (course: string) => string[];
};

/** Every course in the order the student first goes to it, with the same color as in the week. */
export default function ClassList({schedule, titles, previous, kept, onKeep, notes}: ClassListProps) {
    const colorOf = courseColors(schedule.choices.map(({course}) => course));
    const before = new Map(previous?.choices.map((choice) => [choice.course, choice]));

    return (
        <ul className={styles.list}>
            {inWeekOrder(schedule.choices).map((choice, index) => {
                const {course, main} = choice;
                const old = before.get(course);
                return (
                    // A new key replays the animation when the section changes.
                    <li key={`${course} ${main.crn}`} id={classId(course)} data-color={colorOf.get(course)} style={{"--order": index} as CSSProperties}
                        className={`${styles.course} ${colors.course} ${old && old.main.crn !== main.crn ? styles.changed : ""}`}>
                        <h3 className={styles.title}>{titles.get(course) ?? main.title}</h3>
                        <span className={styles.code}>{course}</span>
                        <ClassFacts choice={choice} old={old && timesOf(old) !== timesOf(choice) ? old : undefined}
                                    kept={kept[course] === choice.professor} onKeep={() => onKeep(choice)}/>
                        {notes(course).map((note) => <p key={note} className={styles.warning}>{note}</p>)}
                    </li>
                );
            })}
        </ul>
    );
}

function ClassFacts({choice, old, kept, onKeep}: {choice: Choice; old?: Choice; kept: boolean; onKeep: () => void}) {
    const {main, sections, score, campus} = choice;
    const meetings = sections.flatMap((section) => describeMeetings(section).map((meeting) => ({...meeting, lab: section !== main})));
    const rooms = Array.from(new Set(meetings.map(({room}) => room).filter(Boolean)));
    const exam = describeExam(main);
    const teacher = main.instructors.find(({is_primary}) => is_primary) ?? main.instructors[0];
    const coEd = !campus && main.campus === "Co-Education Classes";

    return (
        <dl className={styles.facts}>
            <dt><Emoji code="1f554" label="When"/></dt>
            <dd>
                {old && <s>{old.sections.flatMap(describeMeetings).map(({days, times}) => `${days} · ${times}`).join(", ")}</s>}
                {meetings.map(({days, times, room, lab}) => (
                    <span key={days + times}>
                        <strong>{days}</strong> · {times}{lab && " (lab)"}{rooms.length > 1 && room && ` · ${room}`}
                    </span>
                ))}
                {!meetings.length && "No set time"}
            </dd>
            {rooms.length === 1 && <><dt><Emoji code="1f4cd" label="Where"/></dt><dd>{rooms[0]}{coEd && " · Co-ed"}</dd></>}
            <dt><Emoji code="1f9d1-200d-1f3eb" label="Professor"/></dt>
            <dd className={styles.professor}>
                {teacher ? (
                    <>
                        {teacher.professor_email
                            ? <Link to={`/professor/${teacher.professor_email}`}>{formatProfessor(teacher.name)}</Link>
                            : <strong>{formatProfessor(teacher.name)}</strong>}
                        <button type="button" aria-pressed={kept} onClick={onKeep}>{kept ? "Keeping ✓" : "Keep"}</button>
                        <span>{score !== null ? `★ ${score.toFixed(1)} from ${plural(teacher.review_count, "review")}` : "No reviews yet"}</span>
                    </>
                ) : "Not announced yet"}
            </dd>
            {exam && <><dt><Emoji code="1f4dd" label="Final exam"/></dt><dd>Final on {exam}</dd></>}
        </dl>
    );
}
