import {useEffect, useMemo, useState} from "react";
import styles from "../../styles/pages/schedule_maker.module.scss";
import {getScheduleSections} from "../../api/schedule.ts";
import AnimatedNumber from "./animated_number.tsx";
import ClassList from "./class_list.tsx";
import Emoji from "./emoji.tsx";
import RegisterList from "./register_list.tsx";
import WeekGrid, {WeekGridLoading} from "./week_grid.tsx";
import {describeChange} from "../../lib/schedule/changes.ts";
import type {Choice} from "../../lib/schedule/choices.ts";
import {creditLoadNote, type Student} from "../../lib/schedule/eligibility.ts";
import {classId, DAY_NAMES, listNames, plural, shortDay} from "../../lib/schedule/format.ts";
import {MAX_COUNT, planSchedule, type Conflict, type Schedule, type UnmetPreference, type Warning} from "../../lib/schedule/planner.ts";
import type {Preferences} from "../../lib/schedule/search.ts";
import type {ScheduleCatalogAPI, ScheduleSectionAPI} from "../../typed/schedule.ts";

type SchedulesStepProps = {
    term: string;
    offered: ScheduleCatalogAPI;
    student: Student;
    selected: string[];
    preferences: Preferences;
    onSelect: (selected: string[]) => void;
    onPreferences: (preferences: Preferences) => void;
    onEdit: () => void;
};

export default function SchedulesStep(props: SchedulesStepProps) {
    const {term, offered, student, selected, preferences, onSelect, onPreferences, onEdit} = props;
    const [sections, setSections] = useState<ScheduleSectionAPI[]>();
    const [failed, setFailed] = useState(false);
    const [attempt, setAttempt] = useState(0);
    // What the last adjustment replaced, to show what it did.
    const [change, setChange] = useState<{before: Schedule; note?: string}>();

    const titles = useMemo(() => new Map(offered.courses.map(({tag, title}) => [tag, title])), [offered]);

    useEffect(() => {
        let cancelled = false;
        setFailed(false);
        getScheduleSections(offered.term, selected).then((result) => {
            if (cancelled) return;
            setSections(result);
            setFailed(!result);
        });
        return () => {
            cancelled = true;
        };
    }, [offered.term, selected, attempt]);

    const plan = useMemo(
        () => sections && planSchedule({courses: selected, sections, student, preferences}),
        [sections, selected, student, preferences],
    );

    if (failed) {
        return (
            <div className={styles.message} role="alert">
                <p>We couldn't load the class times. Check your connection and try again.</p>
                <button type="button" className={styles.secondaryButton} onClick={() => setAttempt(attempt + 1)}>Try again</button>
            </div>
        );
    }
    if (!plan) {
        return (
            <section className={styles.panel} aria-busy="true">
                <h2 className={styles.heading}>Building your week…</h2>
                <WeekGridLoading/>
            </section>
        );
    }

    const {schedule, total, unavailable, conflict} = plan;
    const drop = (courses: string[]) => {
        setChange(undefined);
        onSelect(selected.filter((tag) => !courses.includes(tag)));
    };
    const adjust = (next: Preferences, note?: string) => {
        setChange(schedule ? {before: schedule, note} : undefined);
        onPreferences(next);
    };

    return (
        <section className={styles.panel}>
            {unavailable.map(({course, reason}) => (
                <div key={course} className={styles.warningBox}>
                    <span>
                        <strong>{course}</strong> {reason === "other_campus" ? `is only for ${student.campus === "female" ? "male" : "female"} students` : "isn't offered"} in {term}, so we planned without it.
                    </span>
                    <button type="button" className={styles.linkButton} onClick={() => drop([course])}>Remove</button>
                </div>
            ))}

            {conflict && <ConflictMessage conflict={conflict} onDrop={drop}/>}

            {schedule && (
                <>
                    <h2 className={styles.heading}>{total === 1 ? "The only week that works" : "Here's your week"}</h2>
                    <p className={styles.result} aria-live={change ? "polite" : "off"}>
                        {change ? <span key={JSON.stringify(preferences)}>{change.note ?? describeChange(change.before, schedule)}</span>
                            : total > 1 && <>The best of <AnimatedNumber value={total} from={0}/>{total >= MAX_COUNT && "+"} that fit</>}
                    </p>
                    <Adjustments preferences={preferences} onChange={adjust}/>

                    <ScheduleDetails schedule={schedule} previous={change?.before} titles={titles} preferences={preferences}
                                     onPreferences={adjust}/>
                    <RegisterList schedule={schedule} updatedAt={offered.updated_at}/>
                </>
            )}

            <button type="button" className={styles.secondaryButton} onClick={onEdit}>Change my courses</button>
        </section>
    );
}

function ConflictMessage({conflict, onDrop}: {conflict: Conflict; onDrop: (courses: string[]) => void}) {
    const {courses, fixes} = conflict;
    return (
        <div>
            <h2 className={styles.heading}>These courses don't fit together</h2>
            <p className={styles.intro}>
                {courses.length === 2
                    ? <><strong>{listNames(courses)}</strong> clash in every section.</>
                    : <>There's no way to take <strong>{listNames(courses)}</strong> at the same time.</>}
                {fixes.length > 0 && " Drop one of these and the rest will work:"}
            </p>
            {fixes.slice(0, 4).map(({drop, total}) => (
                <button key={drop.join()} type="button" className={styles.fixButton} onClick={() => onDrop(drop)}>
                    Drop {listNames(drop)}
                    <small>{total >= MAX_COUNT ? `${MAX_COUNT.toLocaleString("en")}+ ways` : plural(total, "way")} to fit the rest</small>
                </button>
            ))}
        </div>
    );
}

function Adjustments({preferences, onChange}: {preferences: Preferences; onChange: (preferences: Preferences) => void}) {
    const toggles = [
        {name: "avoidEarly", label: "No early starts", emoji: "1f634"},
        {name: "bestProfessors", label: "Best professors", emoji: "2b50"},
        {name: "fewerDays", label: "Fewer days", emoji: "1f3d6"},
    ] as const;
    return (
        <div className={styles.adjustments} role="group" aria-label="Adjust">
            {toggles.map(({name, label, emoji}) => (
                <button key={name} type="button" className={styles.adjustment} aria-pressed={Boolean(preferences[name])}
                        onClick={() => onChange({...preferences, [name]: !preferences[name]})}><Emoji code={emoji}/>{label}</button>
            ))}
            <label className={styles.adjustment} data-active={preferences.dayOff !== undefined}>
                <Emoji code="1f6cb"/>
                <select aria-label="Day off" value={preferences.dayOff ?? ""}
                        onChange={(event) => onChange({...preferences, dayOff: event.target.value ? Number(event.target.value) : undefined})}>
                    <option value="">Day off</option>
                    {[1, 2, 3, 4, 5].map((day) => <option key={day} value={day}>{shortDay(day)} off</option>)}
                </select>
            </label>
        </div>
    );
}

type ScheduleDetailsProps = {
    schedule: Schedule;
    previous: Schedule | undefined;
    titles: Map<string, string>;
    preferences: Preferences;
    onPreferences: (preferences: Preferences, note?: string) => void;
};

function ScheduleDetails({schedule, previous, titles, preferences, onPreferences}: ScheduleDetailsProps) {
    const {choices, creditHours, days, averageScore, warnings, unmetPreferences} = schedule;
    const load = creditLoadNote(creditHours);
    const kept = preferences.keepProfessors ?? {};

    const keep = (choice: Choice) => {
        const {[choice.course]: current, ...others} = kept;
        const release = current === choice.professor || !choice.professor;
        onPreferences(
            {...preferences, keepProfessors: release ? others : {...others, [choice.course]: choice.professor!}},
            release ? `${choice.course} can change professor again` : `Keeping this professor for ${choice.course}`,
        );
    };

    const showClass = (course: string) => {
        const element = document.getElementById(classId(course));
        const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        element?.scrollIntoView({behavior: still ? "auto" : "smooth", block: "center"});
        element?.animate([{backgroundColor: "#e0f3fd"}, {backgroundColor: "#e0f3fd", offset: 0.5}, {}], 1600);
    };

    return (
        <>
            <dl className={styles.stats}>
                <div><dd><AnimatedNumber value={days.length}/></dd><dt>{days.length === 1 ? "day" : "days"} on campus</dt></div>
                <div><dd><AnimatedNumber value={creditHours}/></dd><dt>{creditHours === 1 ? "credit" : "credits"}</dt></div>
                {averageScore !== null && <div><dd><AnimatedNumber value={averageScore} decimals={1}/> ★</dd><dt>professors</dt></div>}
            </dl>

            {unmetPreferences.length > 0 && (
                <p className={styles.warningBox}>This is the closest we could get. {unmetPreferences.map((unmet) => describeUnmet(unmet, choices, preferences)).join(" ")}</p>
            )}
            {warnings.filter(({type}) => type === "exam_clash").map((warning) => (
                <p key={describeWarning(warning)} className={styles.warningBox}>{describeWarning(warning)}</p>
            ))}

            <WeekGrid schedule={schedule} titles={titles} previous={previous} onSelect={showClass}/>
            <ClassList schedule={schedule} titles={titles} previous={previous} kept={kept} onKeep={keep}
                       notes={(course) => warnings.filter((warning) => "course" in warning && warning.course === course).map(describeWarning)}/>

            {load && (
                <p className={styles.note}>
                    {load === "below_normal"
                        ? "Under 12 credits usually needs the dean's approval. That's fine if you have it or you're graduating."
                        : "More than 19 credits usually needs approval."}
                </p>
            )}
        </>
    );
}

function describeWarning(warning: Warning): string {
    switch (warning.type) {
        case "full":
            return "Full right now, and so is every other section that fits.";
        case "restricted_college":
            return "Usually for another college. You may need approval.";
        case "restricted_year":
            return `Usually for ${warning.years}. You may need approval.`;
        case "missing_link":
            return "This also needs a lab or tutorial. Check its time with UAEU.";
        case "no_time":
            return "No set class time, so check with the department.";
        case "exam_clash":
            return `The final exams of ${listNames(warning.courses)} overlap in every option.`;
    }
}

function describeUnmet(preference: UnmetPreference, choices: Choice[], {dayOff}: Preferences): string {
    switch (preference.type) {
        case "early":
            return "Some classes still start before 9 AM.";
        case "day_off": {
            const courses = choices.filter(({classes}) => classes.some(({day}) => day === dayOff)).map(({course}) => course);
            return `${listNames(courses)} still ${courses.length === 1 ? "meets" : "meet"} on ${DAY_NAMES[dayOff ?? 0]}.`;
        }
        case "professor":
            return `The ${preference.course} professor you kept doesn't fit.`;
    }
}
