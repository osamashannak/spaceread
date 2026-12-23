import {Link} from "react-router-dom";
import styles from "../../styles/components/schedule/sheet.module.scss";
import colors from "../../styles/components/schedule/colors.module.scss";
import Emoji from "./emoji.tsx";
import Sheet from "./sheet.tsx";
import type {Choice} from "../../lib/schedule/choices.ts";
import {describeExam, describeMeetings, describeSeats, describeSections, formatProfessor, plural, SIDE_NAMES, sideOf} from "../../lib/schedule/format.ts";

type CourseSheetProps = {
    choice: Choice;
    title: string;
    color: number | undefined;
    /** What to know about the course before registering. */
    notes: string[];
    kept: boolean;
    onKeep: () => void;
    /** Missing when there is nothing to suggest instead. */
    onSwap?: () => void;
    onRemove: () => void;
    closing: boolean;
    onClose: () => void;
};

/** Everything about one course in the week, and what can be done with it. */
export default function CourseSheet({choice, title, color, notes, kept, onKeep, onSwap, onRemove, closing, onClose}: CourseSheetProps) {
    const {course, main, sections, score, campus} = choice;
    const meetings = sections.flatMap((section) => describeMeetings(section).map((meeting) => ({...meeting, lab: section !== main})));
    const rooms = Array.from(new Set(meetings.map(({room}) => room).filter(Boolean)));
    const place = (room: string) => {
        const side = sideOf(room);
        return side ? `${room} · ${SIDE_NAMES[side]}` : room;
    };
    const exam = describeExam(main);
    const teacher = main.instructors.find(({is_primary}) => is_primary) ?? main.instructors[0];
    const coEd = !campus && main.campus === "Co-Education Classes";

    return (
        <Sheet title={title} subtitle={`${course} · ${plural(choice.creditHours, "credit")}`} className={`${colors.course} ${styles.colored}`}
               color={color} closing={closing} onClose={onClose}>
            <dl className={styles.facts}>
                <dt><Emoji code="1f554" label="When"/></dt>
                <dd>
                    {meetings.map(({days, times, room, lab}) => (
                        <span key={days + times}>
                            <strong>{days}</strong> · {times}{lab && " (lab)"}{rooms.length > 1 && room && ` · ${place(room)}`}
                        </span>
                    ))}
                    {!meetings.length && "No set time"}
                </dd>
                {rooms.length === 1 && <><dt><Emoji code="1f4cd" label="Where"/></dt><dd>{place(rooms[0])}{coEd && " · Co-ed"}</dd></>}
                <dt><Emoji code="1f9d1-200d-1f3eb" label="Professor"/></dt>
                <dd>
                    {teacher ? (
                        <>
                            {teacher.professor_email
                                ? <Link to={`/professor/${teacher.professor_email}`}>{formatProfessor(teacher.name)}</Link>
                                : <strong>{formatProfessor(teacher.name)}</strong>}
                            <span className={styles.muted}>{score !== null ? `★ ${score.toFixed(1)} from ${plural(teacher.review_count, "review")}` : "No reviews yet"}</span>
                        </>
                    ) : "Not announced yet"}
                </dd>
                {exam && <><dt><Emoji code="1f4dd" label="Final exam"/></dt><dd>Final on {exam}</dd></>}
                <dt><Emoji code="1f4cb" label="Registration"/></dt>
                <dd>{describeSections(choice)} · CRN {sections.map(({crn}) => crn).join(" + ")}<span className={styles.muted}>{describeSeats(choice)}</span></dd>
            </dl>
            {notes.map((note) => <p key={note} className={styles.warning}>{note}</p>)}

            <div className={styles.actions}>
                {onSwap && <button type="button" className={styles.swap} onClick={onSwap}><Emoji code="1fa84" size={22}/>Swap for another course</button>}
                {teacher && <button type="button" aria-pressed={kept} onClick={onKeep}>{kept ? "Keeping professor ✓" : "Keep professor"}</button>}
                <button type="button" onClick={onRemove}>Remove</button>
            </div>
        </Sheet>
    );
}
