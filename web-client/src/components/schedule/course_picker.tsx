import {Fragment, useMemo, useState} from "react";
import styles from "../../styles/pages/schedule_maker.module.scss";
import ChoiceRow from "./choice_row.tsx";
import Collapse from "./collapse.tsx";
import CourseRow from "./course_row.tsx";
import Icon from "./icon.tsx";
import {createSearchIndex, searchPreparedIndex} from "../../lib/search.ts";
import type {Student} from "../../lib/schedule/eligibility.ts";
import {courseLists, type Entry} from "../../lib/schedule/entries.ts";
import {listNames, plural} from "../../lib/schedule/format.ts";
import {describeOffered, type NeedSection, type OfferedCourse} from "../../lib/schedule/needs.ts";
import type {ScheduleCatalogAPI} from "../../typed/schedule.ts";
import type {CourseItem} from "../../typed/searchbox.ts";

const SEARCH_RESULTS = 6;

type CoursePickerProps = {
    term: string;
    offered: ScheduleCatalogAPI;
    student: Student;
    passed: ReadonlySet<string> | null;
    needs: NeedSection[];
    selected: string[];
    colorOf: Record<string, number>;
    notice: string | null;
    /** Adds a course instead of the others, or removes it. */
    onToggle: (course: string, others?: string[]) => void;
    onClose: () => void;
};

/** Every course that can be added to the week, starting with their major. */
export default function CoursePicker(props: CoursePickerProps) {
    const {term, offered, student, passed, needs, selected, colorOf} = props;
    const [query, setQuery] = useState("");
    const [tab, setTab] = useState<string>();
    const [waiting, setWaiting] = useState(false);

    const searchIndex = useMemo(
        () => createSearchIndex(offered.courses.map(({tag, title}) => ({tag, name: title})), "course"),
        [offered],
    );
    const courseByTag = useMemo(() => new Map(offered.courses.map((course) => [course.tag, course])), [offered]);
    const results = query.trim()
        ? searchPreparedIndex(searchIndex, query, SEARCH_RESULTS).flatMap((item) => courseByTag.get((item as CourseItem).tag) ?? [])
        : [];
    const neededByTag = useMemo(() => new Map(needs.flatMap(({courses}) => courses).map((course) => [course.tag, course])), [needs]);

    const lists = useMemo(() => courseLists(needs, selected), [needs, selected]);
    const current = lists.find(({title}) => title === tab) ?? lists.find(({now}) => now.length) ?? lists[0];
    // Nothing to choose from, so these are only mentioned.
    const open = needs.filter(({kind, courses}) => kind === "free" && !courses.length).map(({title, hoursLeft}) =>
        `${plural(hoursLeft, "credit")} ${title === "Minor" ? "for a minor" : "of free electives"}`);

    const row = (course: OfferedCourse, options: {found?: boolean; onDone?: () => void} = {}) => (
        <CourseRow key={course.tag} course={course} color={colorOf[course.tag]} found={options.found}
                   replaces={selected.includes(course.tag) ? [] : course.either.filter((tag) => selected.includes(tag))}
                   partners={passed && !course.missing.length ? course.together.filter((tag) => !selected.includes(tag)) : []}
                   onToggle={() => {
                       props.onToggle(course.tag, course.either);
                       options.onDone?.();
                   }}/>
    );
    const list = (entries: Entry[]) => entries.length > 0 && (
        <ul className={styles.courses}>
            {entries.map((entry) => entry.courses.length === 1 ? row(entry.courses[0]) : (
                <ChoiceRow key={entry.title ?? entry.courses[0].tag} choice={entry} colorOf={colorOf}
                           // The row above already says which list they're from.
                           row={(course, onDone) => row(course.list === entry.title ? {...course, list: undefined} : course, {onDone})}/>
            ))}
        </ul>
    );

    return (
        <div className={styles.picker}>
            <div className={styles.pickerTop}>
                {/* Comes first, so opening this on a phone doesn't open the keyboard. */}
                <button type="button" className={styles.closeButton} aria-label="Close" onClick={props.onClose}><Icon name="close"/></button>
                <label className={styles.search}>
                    <Icon name="search" size={20}/>
                    <input type="search" value={query} placeholder="Find any course" aria-label="Find any course"
                           onChange={(event) => setQuery(event.target.value)}/>
                </label>
            </div>
            <Collapse open={Boolean(props.notice)}><p className={styles.notice} role="status">{props.notice}</p></Collapse>
            {query.trim() && (
                <ul className={styles.courses} aria-label="Search results">
                    {results.map((course) => {
                        const described = neededByTag.get(course.tag) ?? describeOffered(course, offered, student, passed);
                        return described ? row(described, {found: true}) : (
                            <li key={course.tag} className={styles.unavailable}>
                                <strong>{course.title}</strong>
                                <small>{course.tag} · Only for {student.campus === "female" ? "male" : "female"} students</small>
                            </li>
                        );
                    })}
                    {!results.length && <li className={styles.unavailable}>Nothing in {term} matches "{query.trim()}".</li>}
                </ul>
            )}

            {!query.trim() && current && (
                <>
                    {lists.length > 1 && (
                        <div className={styles.tabs} role="group" aria-label="Courses">
                            {lists.map(({title}) => (
                                <button key={title} type="button" aria-pressed={title === current.title} onClick={() => {
                                    setTab(title);
                                    setWaiting(false);
                                }}>{title}</button>
                            ))}
                        </div>
                    )}
                    <Fragment key={current.title}>
                        {list(current.now)}
                        {current.pick && <p className={styles.note}>You only need {current.pick} of the choices.</p>}
                        {current.notOffered.length > 0 && <p className={styles.note}>Not in {term} for you: {listNames(shorten(current.notOffered))}</p>}
                        {current.retired.length > 0 && <p className={styles.note}>Ask your advisor what to take instead of {listNames(shorten(current.retired))}.</p>}
                        {current.later.length > 0 && (
                            <>
                                <button type="button" className={`${styles.linkButton} ${styles.waiting}`} aria-expanded={waiting} onClick={() => setWaiting(!waiting)}>
                                    {waiting ? "Hide" : "Show"} courses you can't take yet
                                </button>
                                <Collapse open={waiting}><div className={styles.later}>{list(current.later)}</div></Collapse>
                            </>
                        )}
                    </Fragment>
                </>
            )}
            {!query.trim() && open.length > 0 && (
                <p className={styles.note}>{lists.length ? "Plus" : "You still need"} {listNames(open)}.</p>
            )}
            {!needs.length && <p className={styles.intro}>You've finished everything in your degree. Congratulations!</p>}
        </div>
    );
}

/** Enough to recognize them, without filling the screen. */
const shorten = (courses: string[]) => courses.length > 8 ? [...courses.slice(0, 6), `${courses.length - 6} more`] : courses;
