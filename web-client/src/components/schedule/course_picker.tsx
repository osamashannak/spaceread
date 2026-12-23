import {useMemo, useState, type ReactNode} from "react";
import styles from "../../styles/pages/schedule_maker.module.scss";
import ChoiceRow from "./choice_row.tsx";
import Collapse from "./collapse.tsx";
import CourseRow from "./course_row.tsx";
import CreditGoal from "./credit_goal.tsx";
import Icon from "./icon.tsx";
import MiniWeek from "./mini_week.tsx";
import {createSearchIndex, searchPreparedIndex} from "../../lib/search.ts";
import type {Student} from "../../lib/schedule/eligibility.ts";
import {listNames, plural} from "../../lib/schedule/format.ts";
import {canTakeNow, describeOffered, groupChoices, type NeedSection, type OfferedCourse} from "../../lib/schedule/needs.ts";
import type {Schedule} from "../../lib/schedule/planner.ts";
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
    /** How many credit hours the student wants, and has so far. */
    credits: number;
    creditHours: number;
    schedule: Schedule | undefined;
    conflict: boolean;
    canFill: boolean;
    filling: boolean;
    notice: string | null;
    /** Adds a course instead of the others, or removes it. */
    onToggle: (course: string, others?: string[]) => void;
    onClear: () => void;
    onFill: () => void;
    onCredits: (credits: number) => void;
    onNext: () => void;
};

export default function CoursePicker(props: CoursePickerProps) {
    const {term, offered, student, passed, needs, selected, colorOf, credits, creditHours, schedule, conflict} = props;
    const [query, setQuery] = useState("");
    const [everything, setEverything] = useState(false);

    const searchIndex = useMemo(
        () => createSearchIndex(offered.courses.map(({tag, title}) => ({tag, name: title})), "course"),
        [offered],
    );
    const courseByTag = useMemo(() => new Map(offered.courses.map((course) => [course.tag, course])), [offered]);
    const results = query.trim()
        ? searchPreparedIndex(searchIndex, query, SEARCH_RESULTS).flatMap((item) => courseByTag.get((item as CourseItem).tag) ?? [])
        : [];
    const neededByTag = useMemo(() => new Map(needs.flatMap(({courses}) => courses).map((course) => [course.tag, course])), [needs]);

    // Courses that have to wait are only in the way, until the student asks for them.
    const sections = needs
        .map((section) => ({...section, courses: everything ? section.courses : section.courses.filter(canTakeNow)}))
        .filter(({kind, all, courses, notOffered}) => everything || kind === "free" || courses.length || (all && notOffered.length));
    const tracks = sections.filter(({kind}) => kind === "track");
    const hidden = needs.some(({courses}) => !courses.every(canTakeNow)) && !everything;

    const row = (course: OfferedCourse, options: {others?: string[]; showEither?: boolean; onDone?: () => void} = {}) => (
        <CourseRow key={course.tag} course={course} color={colorOf[course.tag]} showEither={options.showEither}
                   partners={passed && !course.missing.length ? course.together.filter((tag) => !selected.includes(tag)) : []}
                   onToggle={() => {
                       props.onToggle(course.tag, options.others);
                       options.onDone?.();
                   }}/>
    );
    const list = (section: NeedSection) => (
        <NeedList key={section.title} section={section} term={term}>
            {groupChoices(section.courses).map((courses) => courses.length === 1 ? row(courses[0]) : (
                <ChoiceRow key={courses[0].list ?? courses[0].tag} courses={courses} colorOf={colorOf}
                           row={(course, onDone) => row(course, {others: course.either, onDone})}/>
            ))}
        </NeedList>
    );

    return (
        <section className={styles.pickerPane}>
            <div className={styles.titleRow}>
                <h2 className={styles.heading}>What do you want to take?</h2>
                <button type="button" className={styles.clearButton} disabled={!selected.length} onClick={props.onClear}>Clear all</button>
            </div>

            <CreditGoal goal={credits} picked={creditHours} selected={selected} colorOf={colorOf} canFill={props.canFill} busy={props.filling}
                        onGoal={props.onCredits} onFill={props.onFill} onRemove={props.onToggle}/>
            <Collapse open={Boolean(props.notice)}><p className={styles.notice} role="status">{props.notice}</p></Collapse>

            <label className={styles.search}>
                <Icon name="search" size={20}/>
                <input type="search" value={query} placeholder="Find any course" aria-label="Find any course"
                       onChange={(event) => setQuery(event.target.value)}/>
            </label>
            {query.trim() && (
                <ul className={styles.courses} aria-label="Search results">
                    {results.map((course) => {
                        const described = neededByTag.get(course.tag) ?? describeOffered(course, offered, student, passed);
                        return described ? row(described, {showEither: true}) : (
                            <li key={course.tag} className={styles.unavailable}>
                                <strong>{course.title}</strong>
                                <small>{course.tag} · Only for {student.campus === "female" ? "male" : "female"} students</small>
                            </li>
                        );
                    })}
                    {!results.length && <li className={styles.unavailable}>Nothing in {term} matches "{query.trim()}".</li>}
                </ul>
            )}

            {!query.trim() && sections.filter(({kind}) => kind !== "track").map(list)}
            {!query.trim() && tracks.length > 0 && (
                <details className={`${styles.group} ${styles.tracks}`}>
                    <summary><Icon name="chevron"/>Concentrations<span className={styles.count}>Open yours</span></summary>
                    {tracks.map(list)}
                </details>
            )}
            {!query.trim() && hidden && (
                <button type="button" className={styles.secondaryButton} onClick={() => setEverything(true)}>Show all courses</button>
            )}
            {!needs.length && <p className={styles.intro}>You've finished everything in your degree. Congratulations!</p>}

            <div className={`${styles.tray} ${styles.phoneOnly}`}>
                <button type="button" className={styles.weekButton} disabled={!selected.length} data-conflict={conflict} onClick={props.onNext}>
                    <MiniWeek schedule={schedule} colorOf={colorOf}/>
                    <span>
                        {!selected.length ? "Pick a course first" : conflict ? "These don't fit together" : "See my week"}
                        {selected.length > 0 && <small>{conflict ? "Tap to fix it" : plural(creditHours, "credit")}</small>}
                    </span>
                </button>
            </div>
        </section>
    );
}

function NeedList({section, term, children}: {section: NeedSection; term: string; children: ReactNode[]}) {
    const {kind, title, hoursLeft, all, courses, notOffered} = section;
    // "Pick 2" is simpler than "Pick 6 credits", when every course is the same size.
    const size = courses[0]?.creditHours;
    const count = size && hoursLeft % size === 0 && courses.every(({creditHours}) => creditHours === size) ? hoursLeft / size : plural(hoursLeft, "credit");

    return (
        <section className={styles.need}>
            <h3 className={styles.question}>{title}{!all && <span className={styles.count}>Pick {count}</span>}</h3>
            {kind === "free" && <p className={styles.note}>Any course counts. Find one with the search above.</p>}
            {children.length > 0 && <ul className={styles.courses}>{children}</ul>}
            {notOffered.length > 0 && (
                <p className={styles.note}>
                    Not in {term} for you: {listNames(notOffered.length > 8 ? [...notOffered.slice(0, 6), `${notOffered.length - 6} more`] : notOffered)}
                </p>
            )}
        </section>
    );
}
