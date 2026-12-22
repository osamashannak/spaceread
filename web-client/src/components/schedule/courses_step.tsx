import {useMemo, useState} from "react";
import styles from "../../styles/pages/schedule_maker.module.scss";
import {getScheduleSections} from "../../api/schedule.ts";
import AnimatedNumber from "./animated_number.tsx";
import {createSearchIndex, searchPreparedIndex} from "../../lib/search.ts";
import type {Student} from "../../lib/schedule/eligibility.ts";
import {listNames, plural} from "../../lib/schedule/format.ts";
import {describeOffered, remainingNeeds, suggestionOrder, type NeedSection, type OfferedCourse} from "../../lib/schedule/needs.ts";
import {pickFittingCourses} from "../../lib/schedule/suggest.ts";
import type {Degree, DegreeCatalog} from "../../typed/degree.ts";
import type {ScheduleCatalogAPI} from "../../typed/schedule.ts";
import type {CourseItem} from "../../typed/searchbox.ts";

// The most the schedule API accepts, and more than anyone can register for.
const MAX_COURSES = 12;
const COURSES_SHOWN = 5;
const SUGGESTED_CREDITS = 12;
const SEARCH_RESULTS = 6;

type CoursesStepProps = {
    term: string;
    degree: Degree | undefined;
    catalog: DegreeCatalog;
    offered: ScheduleCatalogAPI;
    student: Student;
    passed: string[] | null;
    selected: string[];
    onChange: (selected: string[]) => void;
    onNext: () => void;
};

export default function CoursesStep(props: CoursesStepProps) {
    const {term, degree, catalog, offered, student, selected, onChange, onNext} = props;
    const [query, setQuery] = useState("");
    const [suggesting, setSuggesting] = useState(false);
    const [notice, setNotice] = useState<string | null>(null);

    const passed = useMemo(() => props.passed && new Set(props.passed), [props.passed]);
    const needs = useMemo(
        () => degree ? remainingNeeds({degree, catalog, offered, student, passed}) : [],
        [degree, catalog, offered, student, passed],
    );
    const searchIndex = useMemo(
        () => createSearchIndex(offered.courses.map(({tag, title}) => ({tag, name: title})), "course"),
        [offered],
    );
    const courseByTag = useMemo(() => new Map(offered.courses.map((course) => [course.tag, course])), [offered]);
    const results = query.trim()
        ? searchPreparedIndex(searchIndex, query, SEARCH_RESULTS).flatMap((item) => courseByTag.get((item as CourseItem).tag) ?? [])
        : [];
    const creditHours = selected.reduce((sum, tag) => sum + (courseByTag.get(tag)?.credit_hours ?? 0), 0);
    const suggestions = useMemo(() => suggestionOrder(needs, passed).map(({tag}) => tag), [needs, passed]);
    const tracks = needs.filter(({kind}) => kind === "track");

    const toggle = (tag: string) => {
        setNotice(null);
        if (selected.includes(tag)) {
            onChange(selected.filter((other) => other !== tag));
        } else if (selected.length < MAX_COURSES) {
            onChange([...selected, tag]);
        } else {
            setNotice(`You can plan up to ${MAX_COURSES} courses at once.`);
        }
    };

    const suggest = async () => {
        setNotice(null);
        setSuggesting(true);
        const candidates = suggestions.filter((tag) => !selected.includes(tag)).slice(0, MAX_COURSES - selected.length);
        const sections = await getScheduleSections(offered.term, [...selected, ...candidates]);
        setSuggesting(false);
        if (!sections) {
            setNotice("We couldn't load the class times. Try again.");
            return;
        }
        const picked = pickFittingCourses(candidates, sections, student, selected);
        if (picked.length === selected.length) {
            setNotice("Nothing else on your list fits with these and has open seats. You can still add full courses.");
            return;
        }
        onChange(picked);
        const pickedHours = picked.reduce((sum, tag) => sum + (courseByTag.get(tag)?.credit_hours ?? 0), 0);
        setNotice(pickedHours < SUGGESTED_CREDITS
            ? "That's all that fits with open seats right now. You can still add full courses or your concentration."
            : "These fit together and have open seats. Swap or add anything you like.");
    };

    const row = (course: OfferedCourse) => (
        <CourseRow key={course.tag} course={course} selected={selected.includes(course.tag)} onToggle={() => toggle(course.tag)}/>
    );

    return (
        <section className={styles.panel}>
            <h2 className={styles.heading}>Pick your {term} courses</h2>
            <p className={styles.intro}>
                {degree ? "Here's what you still need. Just pick courses, we'll find the best times."
                    : "Just pick courses, we'll find the best times."}
            </p>

            <input type="search" className={styles.searchInput} value={query} placeholder="Search any course code or name"
                   aria-label="Search courses" onChange={(event) => setQuery(event.target.value)}/>
            {query.trim() && (
                <ul className={styles.courseList} aria-label="Search results">
                    {results.map((course) => {
                        const described = describeOffered(course, offered, student, passed);
                        return described ? row(described) : (
                            <li key={course.tag} className={styles.unavailable}>
                                <strong>{course.tag}</strong> {course.title}
                                <span className={styles.note}>Only for {student.campus === "female" ? "male" : "female"} students</span>
                            </li>
                        );
                    })}
                    {!results.length && <li className={styles.unavailable}>No {term} course matches "{query.trim()}".</li>}
                </ul>
            )}

            {!query.trim() && suggestions.length > 0 && creditHours < SUGGESTED_CREDITS && (
                <button type="button" className={styles.suggestButton} disabled={suggesting} onClick={suggest}>
                    <strong>{suggesting ? "Finding courses that fit…" : selected.length ? "Fill the rest for me" : "Suggest courses for me"}</strong>
                    <span>Up to {SUGGESTED_CREDITS} credits from your plan that fit together</span>
                </button>
            )}

            {!query.trim() && needs.filter(({kind}) => kind !== "track").map((section) => (
                <NeedList key={section.title} section={section} term={term} row={row}/>
            ))}
            {!query.trim() && tracks.length > 0 && (
                <details className={styles.group}>
                    <summary><span>Concentrations</span><span className={styles.count}>Open yours</span></summary>
                    {tracks.map((section) => <NeedList key={section.title} section={section} term={term} row={row}/>)}
                </details>
            )}
            {degree && !needs.length && <p className={styles.intro}>You've ticked everything in your degree. Congratulations!</p>}

            <div className={styles.tray}>
                {notice && <p className={styles.notice} role="status">{notice}</p>}
                {selected.length > 0 && (
                    <ul className={styles.chips} aria-label="Selected courses">
                        {selected.map((tag) => (
                            <li key={tag}>
                                <button type="button" className={styles.chip} aria-label={`Remove ${tag}`} onClick={() => toggle(tag)}>
                                    {tag} <span aria-hidden="true">×</span>
                                </button>
                            </li>
                        ))}
                    </ul>
                )}
                <div className={styles.trayRow}>
                    <span className={styles.trayTotal}>
                        {plural(selected.length, "course")} · <AnimatedNumber value={creditHours}/> {creditHours === 1 ? "credit" : "credits"}
                    </span>
                    <button type="button" className={styles.primaryButton} disabled={!selected.length} onClick={onNext}>See my schedule</button>
                </div>
            </div>
        </section>
    );
}

function NeedList({section, term, row}: {section: NeedSection; term: string; row: (course: OfferedCourse) => React.ReactNode}) {
    const [expanded, setExpanded] = useState(false);
    const {kind, title, hoursLeft, all, courses, notOffered} = section;
    const hidden = expanded ? 0 : Math.max(0, courses.length - COURSES_SHOWN);

    return (
        <section className={styles.need}>
            <h3 className={styles.needTitle}>
                {title}
                <span className={styles.count}>{all ? `${plural(hoursLeft, "credit")} left` : `Choose ${plural(hoursLeft, "credit")}`}</span>
            </h3>
            {kind === "free" && <p className={styles.note}>Any course counts. Search for one above.</p>}
            <ul className={styles.courseList}>
                {courses.slice(0, courses.length - hidden).map(row)}
            </ul>
            {hidden > 0 && (
                <button type="button" className={styles.linkButton} onClick={() => setExpanded(true)}>Show {hidden} more</button>
            )}
            {notOffered.length > 0 && (
                <p className={styles.note}>
                    Not offered to you in {term}: {listNames(notOffered.length > 8 ? [...notOffered.slice(0, 6), `${notOffered.length - 6} more`] : notOffered)}
                </p>
            )}
        </section>
    );
}

function CourseRow({course, selected, onToggle}: {course: OfferedCourse; selected: boolean; onToggle: () => void}) {
    const {tag, title, creditHours, list, open, restriction, years, missing} = course;
    const notes = [
        restriction === "year" ? `Usually for ${years}` : restriction === "college" ? "Usually for another college" : null,
        missing.length ? `Needs ${missing.slice(0, 2).map((options) => listNames(options.slice(0, 3), "or")).join(missing.some((options) => options.length > 1) ? ", and " : " and ")} first` : null,
        !open ? "Full right now" : null,
    ].filter(Boolean);

    return (
        <li>
            <button type="button" className={styles.courseRow} aria-pressed={selected} onClick={onToggle}>
                <span className={styles.courseText}>
                    <span><strong>{tag}</strong> {title}</span>
                    <span className={styles.note}>
                        {[plural(creditHours, "credit"), list].filter(Boolean).join(" · ")}
                        {notes.length > 0 && <span className={styles.warningText}> · {notes.join(" · ")}</span>}
                    </span>
                </span>
                <span className={styles.toggleIcon} aria-hidden="true">{selected ? "✓" : "+"}</span>
            </button>
        </li>
    );
}
