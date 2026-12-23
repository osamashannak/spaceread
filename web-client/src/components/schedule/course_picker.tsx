import {useMemo, useState} from "react";
import styles from "../../styles/pages/schedule_maker.module.scss";
import colors from "../../styles/components/schedule/colors.module.scss";
import Collapse from "./collapse.tsx";
import CreditGoal from "./credit_goal.tsx";
import Emoji from "./emoji.tsx";
import MiniWeek from "./mini_week.tsx";
import {createSearchIndex, searchPreparedIndex} from "../../lib/search.ts";
import type {Student} from "../../lib/schedule/eligibility.ts";
import {listNames, plural} from "../../lib/schedule/format.ts";
import {describeOffered, type NeedSection, type OfferedCourse} from "../../lib/schedule/needs.ts";
import type {Schedule} from "../../lib/schedule/planner.ts";
import type {ScheduleCatalogAPI} from "../../typed/schedule.ts";
import type {CourseItem} from "../../typed/searchbox.ts";

const COURSES_SHOWN = 6;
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
    onToggle: (course: string) => void;
    onClear: () => void;
    onFill: () => void;
    onCredits: (credits: number) => void;
    onNext: () => void;
};

export default function CoursePicker(props: CoursePickerProps) {
    const {term, offered, student, passed, needs, selected, colorOf, credits, creditHours, schedule, conflict} = props;
    const [query, setQuery] = useState("");

    const searchIndex = useMemo(
        () => createSearchIndex(offered.courses.map(({tag, title}) => ({tag, name: title})), "course"),
        [offered],
    );
    const courseByTag = useMemo(() => new Map(offered.courses.map((course) => [course.tag, course])), [offered]);
    const results = query.trim()
        ? searchPreparedIndex(searchIndex, query, SEARCH_RESULTS).flatMap((item) => courseByTag.get((item as CourseItem).tag) ?? [])
        : [];
    const neededByTag = useMemo(() => new Map(needs.flatMap(({courses}) => courses).map((course) => [course.tag, course])), [needs]);
    const tracks = needs.filter(({kind}) => kind === "track");

    const tile = (course: OfferedCourse) => (
        <CourseTile key={course.tag} course={course} color={colorOf[course.tag]}
                    partners={passed && !course.missing.length ? course.together.filter((tag) => !selected.includes(tag)) : []} onToggle={() => props.onToggle(course.tag)}/>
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
                <Emoji code="1f50d"/>
                <input type="search" value={query} placeholder="Find any course" aria-label="Find any course"
                       onChange={(event) => setQuery(event.target.value)}/>
            </label>
            {query.trim() && (
                <ul className={styles.tiles} aria-label="Search results">
                    {results.map((course) => {
                        const described = neededByTag.get(course.tag) ?? describeOffered(course, offered, student, passed);
                        return described ? tile(described) : (
                            <li key={course.tag} className={styles.unavailable}>
                                <strong>{course.title}</strong>
                                <small>{course.tag} · Only for {student.campus === "female" ? "male" : "female"} students</small>
                            </li>
                        );
                    })}
                    {!results.length && <li className={styles.unavailable}>Nothing in {term} matches "{query.trim()}".</li>}
                </ul>
            )}

            {!query.trim() && needs.filter(({kind}) => kind !== "track").map((section) => (
                <NeedList key={section.title} section={section} term={term} tile={tile}/>
            ))}
            {!query.trim() && tracks.length > 0 && (
                <details className={styles.group}>
                    <summary>Concentrations<span className={styles.count}>Open yours</span></summary>
                    {tracks.map((section) => <NeedList key={section.title} section={section} term={term} tile={tile}/>)}
                </details>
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

function NeedList({section, term, tile}: {section: NeedSection; term: string; tile: (course: OfferedCourse) => React.ReactNode}) {
    const [expanded, setExpanded] = useState(false);
    const {kind, title, hoursLeft, all, oneEach, courses, notOffered} = section;
    const hidden = expanded ? 0 : Math.max(0, courses.length - COURSES_SHOWN);

    return (
        <section className={styles.need}>
            <h3 className={styles.question}>
                {title}<span className={styles.count}>{all ? `${plural(hoursLeft, "credit")} left` : `Pick ${plural(hoursLeft, "credit")}`}</span>
            </h3>
            {oneEach && <p className={styles.note}>Only one course from each area counts.</p>}
            {kind === "free" && <p className={styles.note}>Any course counts. Find one with the search above.</p>}
            <ul className={styles.tiles}>{courses.slice(0, courses.length - hidden).map(tile)}</ul>
            {hidden > 0 && (
                <button type="button" className={styles.secondaryButton} onClick={() => setExpanded(true)}>Show {hidden} more</button>
            )}
            {notOffered.length > 0 && (
                <p className={styles.note}>
                    Not in {term} for you: {listNames(notOffered.length > 8 ? [...notOffered.slice(0, 6), `${notOffered.length - 6} more`] : notOffered)}
                </p>
            )}
        </section>
    );
}

type CourseTileProps = {
    course: OfferedCourse;
    color: number | undefined;
    /** What still has to be picked to go with it. */
    partners: string[];
    onToggle: () => void;
};

function CourseTile({course, color, partners, onToggle}: CourseTileProps) {
    const {tag, title, creditHours, list, open, restriction, years, missing, either} = course;
    const selected = color !== undefined;
    const notes = [
        restriction === "year" ? `Usually for ${years}` : restriction === "college" ? "Usually for another college" : null,
        missing.length ? `Needs ${missing.slice(0, 2).map((options) => listNames(options.slice(0, 3), "or")).join(missing.some((options) => options.length > 1) ? ", and " : " and ")} first` : null,
        !list && either.length && either.length <= 2 ? `Choose ${listNames(["this", ...either], "or")}` : null,
        partners.length ? `Take it with ${listNames(partners)}` : null,
        !open ? "Full" : null,
    ].filter((note) => note !== null);

    return (
        <li>
            <button type="button" className={`${styles.courseTile} ${colors.course}`} data-color={color} aria-pressed={selected} onClick={onToggle}>
                <strong>{title}</strong>
                <small>{[tag, plural(creditHours, "credit"), list].filter(Boolean).join(" · ")}</small>
                {notes.map((note) => <small key={note} className={styles.tag}>{note}</small>)}
                <span className={styles.toggleIcon} aria-hidden="true">{selected ? "✓" : "+"}</span>
            </button>
        </li>
    );
}
