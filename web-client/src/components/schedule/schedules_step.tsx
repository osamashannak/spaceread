import {useEffect, useMemo, useState, type CSSProperties} from "react";
import {Link} from "react-router-dom";
import styles from "../../styles/pages/schedule_maker.module.scss";
import blockStyles from "../../styles/components/schedule/week_grid.module.scss";
import {getScheduleSections} from "../../api/schedule.ts";
import AnimatedNumber from "./animated_number.tsx";
import WeekGrid, {WeekGridLoading} from "./week_grid.tsx";
import {describeChange} from "../../lib/schedule/changes.ts";
import type {Choice} from "../../lib/schedule/choices.ts";
import {creditLoadNote, type Student} from "../../lib/schedule/eligibility.ts";
import {
    DAY_NAMES, describeExam, describeMeetings, describeWeek, formatProfessor, listNames, plural, shortDay,
} from "../../lib/schedule/format.ts";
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
                <h2 className={styles.heading}>Building your schedule…</h2>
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

            {conflict && <ConflictMessage conflict={conflict} onDrop={drop} onEdit={onEdit}/>}

            {schedule && (
                <>
                    <h2 className={styles.heading}>{total === 1 ? "The only schedule that works" : "Your best schedule"}</h2>
                    <p className={styles.result} aria-live={change ? "polite" : "off"}>
                        {change ? <span key={JSON.stringify(preferences)}>{change.note ?? describeChange(change.before, schedule)}</span>
                            : total > 1 && <>Picked from <AnimatedNumber value={total} from={0}/>{total >= MAX_COUNT && "+"} that work</>}
                    </p>
                    <Adjustments preferences={preferences} onChange={adjust}/>

                    <ScheduleDetails schedule={schedule} previous={change?.before} preferences={preferences} onPreferences={adjust}
                                     updatedAt={offered.updated_at}/>
                </>
            )}

            <button type="button" className={styles.secondaryButton} onClick={onEdit}>Change courses</button>
        </section>
    );
}

function ConflictMessage({conflict, onDrop, onEdit}: {conflict: Conflict; onDrop: (courses: string[]) => void; onEdit: () => void}) {
    const {courses, fixes} = conflict;
    return (
        <div className={styles.conflict}>
            <h2 className={styles.heading}>These courses don't fit together</h2>
            <p className={styles.intro}>
                {courses.length === 2
                    ? <><strong>{listNames(courses)}</strong> clash in every section.</>
                    : <>There's no way to take <strong>{listNames(courses)}</strong> at the same time.</>}
                {fixes.length > 0 && " Drop one of these and the rest will work:"}
            </p>
            {fixes.slice(0, 4).map(({drop, total}) => (
                <button key={drop.join()} type="button" className={styles.fixButton} onClick={() => onDrop(drop)}>
                    <strong>Drop {listNames(drop)}</strong>
                    <span>{total >= MAX_COUNT ? `${MAX_COUNT.toLocaleString("en")}+ schedules` : plural(total, "schedule")}</span>
                </button>
            ))}
            <p className={styles.note}>Or <button type="button" className={styles.linkButton} onClick={onEdit}>swap it for another course</button></p>
        </div>
    );
}

function Adjustments({preferences, onChange}: {preferences: Preferences; onChange: (preferences: Preferences) => void}) {
    const toggles = [
        {name: "avoidEarly", label: "No early starts"},
        {name: "bestProfessors", label: "Best professors"},
        {name: "fewerDays", label: "Fewer days"},
    ] as const;
    return (
        <div className={styles.adjustments} role="group" aria-label="Adjust">
            {toggles.map(({name, label}) => (
                <button key={name} type="button" className={styles.adjustment} aria-pressed={Boolean(preferences[name])}
                        onClick={() => onChange({...preferences, [name]: !preferences[name]})}>{label}</button>
            ))}
            <select className={styles.adjustment} aria-label="Day off" data-active={preferences.dayOff !== undefined}
                    value={preferences.dayOff ?? ""}
                    onChange={(event) => onChange({...preferences, dayOff: event.target.value ? Number(event.target.value) : undefined})}>
                <option value="">Day off ▾</option>
                {[1, 2, 3, 4, 5].map((day) => <option key={day} value={day}>{shortDay(day)} off</option>)}
            </select>
        </div>
    );
}

type ScheduleDetailsProps = {
    schedule: Schedule;
    previous: Schedule | undefined;
    preferences: Preferences;
    onPreferences: (preferences: Preferences, note?: string) => void;
    updatedAt: string;
};

function ScheduleDetails({schedule, previous, preferences, onPreferences, updatedAt}: ScheduleDetailsProps) {
    const {choices, creditHours, averageScore, reviewedCourses, warnings, unmetPreferences, backups} = schedule;
    const load = creditLoadNote(creditHours);
    const kept = preferences.keepProfessors ?? {};

    const before = new Map(previous?.choices.map((choice) => [choice.course, choice.main.crn]));

    const keep = (choice: Choice) => {
        const {[choice.course]: current, ...others} = kept;
        const release = current === choice.professor || !choice.professor;
        onPreferences(
            {...preferences, keepProfessors: release ? others : {...others, [choice.course]: choice.professor!}},
            release ? `${choice.course} can change professor again` : `Keeping this professor for ${choice.course}`,
        );
    };

    return (
        <>
            <div className={styles.summary}>
                <strong>{describeWeek(schedule)}</strong>
                <span>
                    {plural(creditHours, "credit")}
                    {averageScore !== null && <> · Professors average <AnimatedNumber value={averageScore} decimals={1}/>/5</>}
                    {averageScore !== null && reviewedCourses < choices.length && ` (${reviewedCourses} of ${choices.length} rated)`}
                </span>
            </div>

            {unmetPreferences.length > 0 && (
                <p className={styles.warningBox}>This is the closest we could get. {unmetPreferences.map((unmet) => describeUnmet(unmet, choices, preferences)).join(" ")}</p>
            )}
            {warnings.filter(({type}) => type === "exam_clash").map((warning) => (
                <p key={describeWarning(warning)} className={styles.warningBox}>{describeWarning(warning)}</p>
            ))}

            <WeekGrid schedule={schedule} previous={previous}/>

            <ul className={styles.sections}>
                {choices.map((choice, index) => (
                    // A new key replays the animation when the section changes.
                    <li key={`${choice.course} ${choice.main.crn}`} data-color={index % 8} style={{"--order": index} as CSSProperties}
                        className={`${styles.section} ${blockStyles.colored} ${previous && before.get(choice.course) !== choice.main.crn ? styles.changed : ""}`}>
                        <ChoiceDetails choice={choice} kept={kept[choice.course] === choice.professor} onKeep={() => keep(choice)}
                                       warnings={warnings.filter((warning) => "course" in warning && warning.course === choice.course)}/>
                        {backups[choice.course] && <Backup choice={backups[choice.course]}/>}
                    </li>
                ))}
            </ul>

            {load && (
                <p className={styles.note}>
                    {load === "below_normal"
                        ? "Under 12 credits usually needs the dean's approval. That's fine if you have it or you're graduating."
                        : "More than 19 credits usually needs approval."}
                </p>
            )}
            <div className={styles.register}>
                <h3>When registration opens for you</h3>
                <p>Open <strong>Plans</strong> in UAEU registration, press <strong>View Sections</strong> on each course, add the section above, then <strong>Submit</strong>. If it's full, use the backup.</p>
                <p className={styles.note}>
                    Seats and times were copied from UAEU {describeAge(updatedAt)}. Check your degree plan and prerequisites before you register.
                </p>
            </div>
        </>
    );
}

function ChoiceDetails({choice, kept, onKeep, warnings}: {choice: Choice; kept: boolean; onKeep: () => void; warnings: Warning[]}) {
    const {main, sections, score} = choice;
    const exam = describeExam(main);
    const teacher = main.instructors.find(({is_primary}) => is_primary) ?? main.instructors[0];

    return (
        <>
            <h3 className={styles.sectionTitle}><strong>{choice.course}</strong> {main.title}</h3>
            {sections.map((section) => (
                <div key={section.crn} className={styles.sectionLine}>
                    {describeMeetings(section).map(({days, times, room}) => (
                        <span key={days + times}>{days} · {times}{room && ` · ${room}`}</span>
                    ))}
                    <span className={styles.note}>
                        {section === main ? "Section" : "Lab"} {section.sequence}
                        {section.campus === "Co-Education Classes" && !choice.campus && " · Co-ed"} · CRN {section.crn}
                        {section.seats_available > 0 && ` · ${plural(section.seats_available, "seat")} left`}
                    </span>
                </div>
            ))}
            <div className={styles.professor}>
                {teacher ? (
                    <>
                        {teacher.professor_email
                            ? <Link to={`/professor/${teacher.professor_email}`}>{formatProfessor(teacher.name)}</Link>
                            : <span>{formatProfessor(teacher.name)}</span>}
                        <span className={styles.note}>
                            {score !== null ? `${score.toFixed(1)}/5 from ${plural(teacher.review_count, "review")}` : "No reviews yet"}
                        </span>
                        <button type="button" className={styles.linkButton} aria-pressed={kept} onClick={onKeep}>{kept ? "Keeping ✓" : "Keep professor"}</button>
                    </>
                ) : <span className={styles.note}>Professor not announced</span>}
            </div>
            {exam && <span className={styles.note}>Final exam: {exam}</span>}
            {warnings.map((warning) => <span key={warning.type} className={styles.warningText}>{describeWarning(warning)}</span>)}
        </>
    );
}

function Backup({choice}: {choice: Choice}) {
    const {main, sections, score} = choice;
    const teacher = main.instructors.find(({is_primary}) => is_primary) ?? main.instructors[0];
    const times = sections.flatMap(describeMeetings).map(({days, times: hours}) => `${days} ${hours}`).join(" and ");
    return (
        <details className={styles.backup}>
            <summary>Backup if it's full: section {main.sequence}</summary>
            <span>{times || "No set time"}</span>
            <span className={styles.note}>
                CRN {sections.map(({crn}) => crn).join(" + ")}
                {teacher && ` · ${formatProfessor(teacher.name)}`}
                {score !== null && ` · ${score.toFixed(1)}/5`}
            </span>
        </details>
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

function describeAge(updatedAt: string): string {
    const minutes = Math.max(0, Math.round((Date.now() - new Date(updatedAt).getTime()) / 60_000));
    if (minutes < 60) {
        return minutes < 2 ? "just now" : `${minutes} minutes ago`;
    }
    const hours = Math.round(minutes / 60);
    return hours < 48 ? `${plural(hours, "hour")} ago` : `${Math.round(hours / 24)} days ago`;
}
