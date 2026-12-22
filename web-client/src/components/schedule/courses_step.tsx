import {useMemo, useState} from "react";
import styles from "../../styles/pages/schedule_maker.module.scss";
import {getScheduleSections} from "../../api/schedule.ts";
import colors from "../../styles/components/schedule/colors.module.scss";
import CreditGoal from "./credit_goal.tsx";
import Emoji from "./emoji.tsx";
import {createSearchIndex, searchPreparedIndex} from "../../lib/search.ts";
import type {Student} from "../../lib/schedule/eligibility.ts";
import {courseColors, listNames, plural} from "../../lib/schedule/format.ts";
import {describeOffered, remainingNeeds, suggestionOrder, type NeedSection, type OfferedCourse} from "../../lib/schedule/needs.ts";
import {pickFittingCourses} from "../../lib/schedule/suggest.ts";
import type {Degree, DegreeCatalog} from "../../typed/degree.ts";
import type {ScheduleCatalogAPI} from "../../typed/schedule.ts";
import type {CourseItem} from "../../typed/searchbox.ts";

// The most the schedule API accepts, and more than anyone can register for.
const MAX_COURSES = 12;
const COURSES_SHOWN = 6;
const SEARCH_RESULTS = 6;

type CoursesStepProps = {
    term: string;
    degree: Degree | undefined;
    catalog: DegreeCatalog;
    offered: ScheduleCatalogAPI;
    student: Student;
    passed: string[] | null;
    selected: string[];
    credits: number;
    onChange: (selected: string[]) => void;
    onCredits: (credits: number) => void;
    onNext: () => void;
};

export default function CoursesStep(props: CoursesStepProps) {
    const {term, degree, catalog, offered, student, selected, credits, onChange, onCredits, onNext} = props;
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
    const hoursOf = (tags: string[]) => tags.reduce((sum, tag) => sum + (courseByTag.get(tag)?.credit_hours ?? 0), 0);
    const creditHours = hoursOf(selected);
    const colorOf = courseColors(selected);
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
        let picked = selected;
        // A fuller semester can take more candidates than the API sends at once.
        for (let from = 0; from < suggestions.length && hoursOf(picked) < credits && picked.length < MAX_COURSES; from += MAX_COURSES) {
            const candidates = suggestions.slice(from, from + MAX_COURSES);
            const sections = await getScheduleSections(offered.term, candidates);
            const own = await getScheduleSections(offered.term, picked);
            if (!sections || !own) {
                setSuggesting(false);
                setNotice("We couldn't load the class times. Try again.");
                return;
            }
            picked = pickFittingCourses(candidates, [...own, ...sections], student, picked, credits).slice(0, MAX_COURSES);
        }
        setSuggesting(false);
        onChange(picked);
        if (hoursOf(picked) < credits) {
            setNotice("That's all that fits with open seats. Add a full course or one from your concentration.");
        }
    };

    const tile = (course: OfferedCourse) => (
        <CourseTile key={course.tag} course={course} color={colorOf.get(course.tag)} onToggle={() => toggle(course.tag)}/>
    );

    return (
        <section className={styles.panel}>
            <h2 className={styles.heading}>What are you taking?</h2>

            {suggestions.length > 0 && (
                <CreditGoal goal={credits} picked={creditHours} busy={suggesting} onGoal={onCredits} onFill={suggest}/>
            )}

            <label className={styles.search}>
                <Emoji code="1f50d"/>
                <input type="search" value={query} placeholder="Find any course" aria-label="Find any course"
                       onChange={(event) => setQuery(event.target.value)}/>
            </label>
            {query.trim() && (
                <ul className={styles.tiles} aria-label="Search results">
                    {results.map((course) => {
                        const described = describeOffered(course, offered, student, passed);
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
            {degree && !needs.length && <p className={styles.intro}>You've finished everything in your degree. Congratulations!</p>}

            <div className={styles.tray}>
                {notice && <p className={styles.notice} role="status">{notice}</p>}
                {selected.length > 0 && (
                    <ul className={styles.chips} aria-label="Your courses">
                        {selected.map((tag) => (
                            <li key={tag}>
                                <button type="button" className={`${styles.chip} ${colors.course}`} data-color={colorOf.get(tag)}
                                        aria-label={`Remove ${tag}`} onClick={() => toggle(tag)}>
                                    {tag} <span aria-hidden="true">✕</span>
                                </button>
                            </li>
                        ))}
                    </ul>
                )}
                <button type="button" className={styles.primaryButton} disabled={!selected.length} onClick={onNext}>
                    {selected.length ? `Show my week (${plural(creditHours, "credit")})` : "Pick a course first"}
                </button>
            </div>
        </section>
    );
}

function NeedList({section, term, tile}: {section: NeedSection; term: string; tile: (course: OfferedCourse) => React.ReactNode}) {
    const [expanded, setExpanded] = useState(false);
    const {kind, title, hoursLeft, all, courses, notOffered} = section;
    const hidden = expanded ? 0 : Math.max(0, courses.length - COURSES_SHOWN);

    return (
        <section className={styles.need}>
            <h3 className={styles.question}>
                {title}<span className={styles.count}>{all ? `${plural(hoursLeft, "credit")} left` : `Pick ${plural(hoursLeft, "credit")}`}</span>
            </h3>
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

function CourseTile({course, color, onToggle}: {course: OfferedCourse; color: number | undefined; onToggle: () => void}) {
    const {tag, title, creditHours, list, open, restriction, years, missing} = course;
    const selected = color !== undefined;
    const notes = [
        restriction === "year" ? `Usually for ${years}` : restriction === "college" ? "Usually for another college" : null,
        missing.length ? `Needs ${missing.slice(0, 2).map((options) => listNames(options.slice(0, 3), "or")).join(missing.some((options) => options.length > 1) ? ", and " : " and ")} first` : null,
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
