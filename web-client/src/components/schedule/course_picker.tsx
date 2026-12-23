import {useMemo, useState, type ReactNode} from "react";
import styles from "../../styles/pages/schedule_maker.module.scss";
import ChoiceRow from "./choice_row.tsx";
import Collapse from "./collapse.tsx";
import CourseRow from "./course_row.tsx";
import Emoji from "./emoji.tsx";
import Folder from "./folder.tsx";
import Icon from "./icon.tsx";
import {createSearchIndex, searchPreparedIndex} from "../../lib/search.ts";
import type {Student} from "../../lib/schedule/eligibility.ts";
import {listNames, plural} from "../../lib/schedule/format.ts";
import {canTakeNow, describeOffered, groupChoices, wholeArea, type NeedSection, type OfferedCourse} from "../../lib/schedule/needs.ts";
import type {ScheduleCatalogAPI} from "../../typed/schedule.ts";
import type {CourseItem} from "../../typed/searchbox.ts";

const SEARCH_RESULTS = 6;
// About a semester, so it's quick to go through.
const PICKS = 5;

const FOLDERS: {title: string; kinds: NeedSection["kind"][]}[] = [
    {title: "For your major", kinds: ["required", "choice"]},
    {title: "General education", kinds: ["general"]},
    {title: "Concentrations", kinds: ["track"]},
    {title: "Free electives", kinds: ["free"]},
];

type CoursePickerProps = {
    term: string;
    offered: ScheduleCatalogAPI;
    student: Student;
    passed: ReadonlySet<string> | null;
    needs: NeedSection[];
    selected: string[];
    colorOf: Record<string, number>;
    /** How many credit hours are still missing. */
    left: number;
    /** What to take next, best first. Only asked once, so rows don't move while the student picks. */
    suggest: () => OfferedCourse[];
    filling: boolean;
    notice: string | null;
    /** Adds a course instead of the others, or removes it. */
    onToggle: (course: string, others?: string[]) => void;
    onFill: () => void;
    onClose: () => void;
};

/** Every course that can be added to the week, starting with a few good ones. */
export default function CoursePicker(props: CoursePickerProps) {
    const {term, offered, student, passed, needs, selected, colorOf, left} = props;
    const [query, setQuery] = useState("");
    const [suggested] = useState(props.suggest);

    const searchIndex = useMemo(
        () => createSearchIndex(offered.courses.map(({tag, title}) => ({tag, name: title})), "course"),
        [offered],
    );
    const courseByTag = useMemo(() => new Map(offered.courses.map((course) => [course.tag, course])), [offered]);
    const results = query.trim()
        ? searchPreparedIndex(searchIndex, query, SEARCH_RESULTS).flatMap((item) => courseByTag.get((item as CourseItem).tag) ?? [])
        : [];
    const neededByTag = useMemo(() => new Map(needs.flatMap(({courses}) => courses).map((course) => [course.tag, course])), [needs]);

    // Courses that have to wait are only in the way, so they get their own place.
    const sections = needs.map((section) => {
        const rows = groupChoices(section.courses.filter(canTakeNow)).map((group) => wholeArea(group, needs, selected));
        return {...section, rows, useful: section.kind === "free" || rows.length > 0 || (section.all && section.notOffered.length > 0)};
    });
    const shown = new Set(sections.flatMap(({rows}) => rows.flat()).map(({tag}) => tag));
    const waiting = sections.flatMap((section) => {
        const courses = section.courses.filter(({tag}) => !shown.has(tag));
        const notOffered = section.useful ? [] : section.notOffered;
        return courses.length || notOffered.length ? [{...section, notOffered, rows: groupChoices(courses)}] : [];
    });
    const picks = suggested.flatMap(({tag}) => sections.flatMap(({rows}) => rows.filter((courses) => courses.some((course) => course.tag === tag))))
        .filter((courses, i, all) => all.findIndex(([first]) => first.tag === courses[0].tag) === i)
        .slice(0, PICKS);

    const row = (course: OfferedCourse, options: {found?: boolean; onDone?: () => void} = {}) => (
        <CourseRow key={course.tag} course={course} color={colorOf[course.tag]} found={options.found}
                   replaces={selected.includes(course.tag) ? [] : course.either.filter((tag) => selected.includes(tag))}
                   partners={passed && !course.missing.length ? course.together.filter((tag) => !selected.includes(tag)) : []}
                   onToggle={() => {
                       props.onToggle(course.tag, course.either);
                       options.onDone?.();
                   }}/>
    );
    const list = (rows: OfferedCourse[][]) => rows.length > 0 && (
        <ul className={styles.courses}>
            {rows.map((courses) => courses.length === 1 ? row(courses[0]) : (
                <ChoiceRow key={courses[0].list ?? courses[0].tag} courses={courses} colorOf={colorOf}
                           // The row above already says which list they're from.
                           row={(course, onDone) => row({...course, list: undefined}, {onDone})}/>
            ))}
        </ul>
    );
    const need = (section: NeedSection & {rows: OfferedCourse[][]}, title?: string) => (
        <Need key={section.title} section={section} title={title} term={term}>{list(section.rows)}</Need>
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

            {!query.trim() && (
                <>
                    {picks.length > 0 && <h3 className={styles.question}>Good picks for you</h3>}
                    {list(picks)}
                    <Collapse open={left > 0 && suggested.length > 0 && selected.length > 0}>
                        <button type="button" className={styles.magicButton} disabled={props.filling} onClick={props.onFill}>
                            <Emoji code="1fa84" size={22}/>{props.filling ? "Finding courses…" : `Fill the other ${left} for me`}
                        </button>
                    </Collapse>
                    <div className={styles.folders}>
                        {FOLDERS.map(({title, kinds}, i) => {
                            const inside = sections.filter(({kind, useful}) => useful && kinds.includes(kind));
                            return inside.length > 0 && (
                                <Folder key={title} title={title} startOpen={!picks.length && !i}>
                                    {inside.map((section) => need(section, section.title === title ? undefined : section.title))}
                                </Folder>
                            );
                        })}
                        {waiting.length > 0 && <Folder title="Can't take right now">{waiting.map((section) => need(section, section.title))}</Folder>}
                    </div>
                </>
            )}
            {!needs.length && <p className={styles.intro}>You've finished everything in your degree. Congratulations!</p>}
        </div>
    );
}

type NeedProps = {
    section: NeedSection;
    /** Left out when the folder already says it. */
    title?: string;
    term: string;
    children: ReactNode;
};

function Need({section, title, term, children}: NeedProps) {
    const {kind, hoursLeft, all, courses, notOffered} = section;
    // "Pick 2" is simpler than "Pick 6 credits", when every course is the same size.
    const size = courses[0]?.creditHours;
    const count = size && hoursLeft % size === 0 && courses.every(({creditHours}) => creditHours === size) ? hoursLeft / size : plural(hoursLeft, "credit");

    return (
        <div className={styles.need}>
            {(title || !all) && <h4>{title}{!all && <span>Pick {count}</span>}</h4>}
            {kind === "free" && <p className={styles.note}>Any course counts. Find one with the search above.</p>}
            {children}
            {notOffered.length > 0 && (
                <p className={styles.note}>
                    Not in {term} for you: {listNames(notOffered.length > 8 ? [...notOffered.slice(0, 6), `${notOffered.length - 6} more`] : notOffered)}
                </p>
            )}
        </div>
    );
}
