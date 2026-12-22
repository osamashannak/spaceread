import {useEffect, useMemo, useRef, useState} from "react";
import styles from "../../styles/pages/schedule_maker.module.scss";
import {getScheduleSections} from "../../api/schedule.ts";
import CoursePicker from "./course_picker.tsx";
import CourseSheet from "./course_sheet.tsx";
import Emoji from "./emoji.tsx";
import Improvements from "./improvements.tsx";
import RegisterSheet from "./register_sheet.tsx";
import WeekGrid, {EmptyWeek} from "./week_grid.tsx";
import {describeChange} from "../../lib/schedule/changes.ts";
import type {Choice} from "../../lib/schedule/choices.ts";
import {creditLoadNote, type Student} from "../../lib/schedule/eligibility.ts";
import {courseColors, DAY_NAMES, listNames, plural} from "../../lib/schedule/format.ts";
import {remainingNeeds, suggestionOrder} from "../../lib/schedule/needs.ts";
import {MAX_COUNT, planSchedule, type Conflict, type Schedule, type UnmetPreference, type Warning} from "../../lib/schedule/planner.ts";
import type {Preferences} from "../../lib/schedule/search.ts";
import type {PlannerState} from "../../lib/schedule/storage.ts";
import {pickFittingCourses} from "../../lib/schedule/suggest.ts";
import type {Degree, DegreeCatalog} from "../../typed/degree.ts";
import type {ScheduleCatalogAPI, ScheduleSectionAPI} from "../../typed/schedule.ts";

// The most the schedule API accepts, and more than anyone can register for.
const MAX_COURSES = 12;

/** What the last change replaced, to show what moved. A null note says nothing about it. */
interface Change {
    before: Schedule;
    /** The preferences the week had before. */
    asked: Preferences;
    note?: string | null;
}

type PlanStepProps = {
    /** What phones show. Larger screens have room for both. */
    view: "courses" | "schedules";
    term: string;
    degree: Degree;
    catalog: DegreeCatalog;
    offered: ScheduleCatalogAPI;
    student: Student;
    state: PlannerState;
    onChange: (changes: Partial<PlannerState>) => void;
    onView: (view: "courses" | "schedules") => void;
};

/** Picking courses and the week they make, which updates with every change. */
export default function PlanStep({view, term, degree, catalog, offered, student, state, onChange, onView}: PlanStepProps) {
    const {selected, credits, preferences} = state;
    const [loaded, setLoaded] = useState<{courses: string[]; sections: ScheduleSectionAPI[]}>();
    const [failed, setFailed] = useState(false);
    const [attempt, setAttempt] = useState(0);
    const [change, setChange] = useState<Change>();
    const [filling, setFilling] = useState(false);
    const [notice, setNotice] = useState<string | null>(null);
    const [open, setOpen] = useState<string | null>(null);
    const [registering, setRegistering] = useState(false);
    // Courses the student swapped away, so they don't come right back.
    const swappedAway = useRef(new Set<string>());
    const latest = useRef(selected);
    latest.current = selected;

    const titles = useMemo(() => new Map(offered.courses.map(({tag, title}) => [tag, title])), [offered]);
    const creditsByTag = useMemo(() => new Map(offered.courses.map(({tag, credit_hours}) => [tag, credit_hours])), [offered]);
    const colorOf = useMemo(() => courseColors(selected, state.colors), [selected, state.colors]);
    const passed = useMemo(() => state.passed && new Set(state.passed), [state.passed]);
    const needs = useMemo(() => remainingNeeds({degree, catalog, offered, student, passed}), [degree, catalog, offered, student, passed]);
    const suggestions = useMemo(() => suggestionOrder(needs, passed).map(({tag}) => tag), [needs, passed]);
    const hoursOf = (courses: string[]) => courses.reduce((sum, tag) => sum + (creditsByTag.get(tag) ?? 0), 0);

    useEffect(() => {
        let cancelled = false;
        setFailed(false);
        getScheduleSections(offered.term, selected).then((sections) => {
            if (cancelled) return;
            // The last week stays up until the new one is ready.
            setLoaded(sections && {courses: selected, sections});
            setFailed(!sections);
        });
        return () => {
            cancelled = true;
        };
    }, [offered.term, selected, attempt]);

    const plan = useMemo(
        () => loaded?.courses.length && selected.length ? planSchedule({...loaded, student, preferences, draft: true}) : undefined,
        [loaded, selected.length, student, preferences],
    );
    const schedule = plan?.schedule ?? undefined;

    const select = (next: string[], note: string | null = null) => {
        setNotice(null);
        setChange(schedule && {before: schedule, asked: preferences, note});
        // An empty week is a fresh start.
        onChange({selected: next, colors: courseColors(next, colorOf), ...(!next.length && {preferences: {}})});
    };
    const adjust = (next: Preferences, note?: string) => {
        setChange(schedule && {before: schedule, asked: preferences, note});
        onChange({preferences: next});
    };
    const toggle = (tag: string) => {
        if (selected.includes(tag)) {
            select(selected.filter((other) => other !== tag));
        } else if (selected.length < MAX_COURSES) {
            select([...selected, tag]);
        } else {
            setNotice(`You can plan up to ${MAX_COURSES} courses at once.`);
        }
    };
    const show = (next: "courses" | "schedules") => {
        setChange(undefined);
        onView(next);
    };

    /** Adds suggested courses that fit, up to the credit hours. Undefined when their times can't be loaded. */
    const addFitting = async (courses: string[], goal: number, skip?: ReadonlySet<string>) => {
        const candidates = suggestions.filter((tag) => !courses.includes(tag) && !skip?.has(tag));
        let picked = courses;
        // A fuller semester can take more candidates than the API sends at once.
        for (let from = 0; from < candidates.length && hoursOf(picked) < goal && picked.length < MAX_COURSES; from += MAX_COURSES) {
            const batch = candidates.slice(from, from + MAX_COURSES);
            const [own, sections] = await Promise.all([picked, batch].map((tags) => getScheduleSections(offered.term, tags)));
            if (!own || !sections) {
                return undefined;
            }
            picked = pickFittingCourses(batch, [...own, ...sections], student, picked, goal).slice(0, MAX_COURSES);
        }
        return picked;
    };

    const fill = async () => {
        setNotice(null);
        setFilling(true);
        const picked = await addFitting(selected, credits);
        setFilling(false);
        if (latest.current !== selected) {
            return;
        }
        if (!picked) {
            setNotice("We couldn't load the class times. Try again.");
            return;
        }
        select(picked);
        if (hoursOf(picked) < credits) {
            setNotice("That's all that fits with open seats. Add a full course or one from your concentration.");
        }
    };

    const swap = async (course: string) => {
        setOpen(null);
        swappedAway.current.add(course);
        const others = selected.filter((tag) => tag !== course);
        const picked = await addFitting(others, hoursOf(selected), swappedAway.current);
        if (latest.current !== selected) {
            return;
        }
        const added = picked?.filter((tag) => !others.includes(tag)) ?? [];
        if (picked && added.length) {
            select(picked, `Swapped ${course} for ${listNames(added)}`);
        } else if (schedule) {
            // Next time, start again from the first suggestion.
            swappedAway.current.clear();
            setChange({before: schedule, asked: preferences, note: picked ? "No other suggested course fits here" : "We couldn't load the class times. Try again."});
        }
    };

    const choice = schedule?.choices.find(({course}) => course === open);
    const kept = preferences.keepProfessors ?? {};
    const keep = ({course, professor}: Choice) => {
        const {[course]: current, ...others} = kept;
        const release = current === professor || !professor;
        adjust(
            {...preferences, keepProfessors: release ? others : {...others, [course]: professor}},
            release ? `${course} can change professor again` : `Keeping this professor for ${course}`,
        );
    };

    return (
        <div className={styles.plan} data-view={view}>
            <CoursePicker term={term} offered={offered} student={student} passed={passed} needs={needs}
                          selected={selected} colorOf={colorOf} credits={credits} creditHours={hoursOf(selected)}
                          schedule={schedule} conflict={Boolean(plan?.conflict)}
                          canFill={suggestions.length > 0} filling={filling} notice={notice}
                          onToggle={toggle} onClear={() => select([])} onFill={fill}
                          onCredits={(next) => onChange({credits: next})} onNext={() => show("schedules")}/>

            <section className={styles.weekPane} aria-label="Your week" aria-busy={selected.length > 0 && !plan && !failed}>
                {failed ? (
                    <div className={styles.message} role="alert">
                        <p>We couldn't load the class times. Check your connection and try again.</p>
                        <button type="button" className={styles.secondaryButton} onClick={() => setAttempt(attempt + 1)}>Try again</button>
                    </div>
                ) : !plan ? (
                    <>
                        <h2 className={styles.heading}>{selected.length ? "Building your week…" : "Your week"}</h2>
                        <p className={styles.result}>{!selected.length && "Pick a course and it shows up here."}</p>
                        <EmptyWeek searching={selected.length > 0}/>
                    </>
                ) : (
                    <>
                        {plan.unavailable.map(({course, reason}) => (
                            <div key={course} className={styles.warningBox}>
                                <span>
                                    <strong>{course}</strong> {reason === "other_campus" ? `is only for ${student.campus === "female" ? "male" : "female"} students` : "isn't offered"} in {term}, so we planned without it.
                                </span>
                                <button type="button" className={styles.linkButton} onClick={() => toggle(course)}>Remove</button>
                            </div>
                        ))}
                        {plan.conflict && (
                            <ConflictMessage conflict={plan.conflict} onDrop={(courses) => select(selected.filter((tag) => !courses.includes(tag)))}/>
                        )}
                        {schedule && (
                            <Week schedule={schedule} total={plan.total} change={change} titles={titles} colorOf={colorOf} preferences={preferences}
                                  onAdjust={adjust} onOpen={setOpen} onRegister={() => setRegistering(true)}/>
                        )}
                        <WeekTray rough={isRough(preferences) && plan.total > 1} canRegister={Boolean(schedule)}
                                  onCourses={() => show("courses")} onRegister={() => setRegistering(true)}
                                  onImprove={() => adjust({...preferences, avoidEarly: true, bestProfessors: true, fewerDays: true, shortGaps: true})}/>
                    </>
                )}
            </section>

            {choice && schedule && (
                <CourseSheet choice={choice} title={titles.get(choice.course) ?? choice.main.title}
                             color={colorOf[choice.course]}
                             notes={schedule.warnings.filter((warning) => concerns(warning, choice.course)).map(describeWarning)}
                             kept={kept[choice.course] !== undefined && kept[choice.course] === choice.professor} onKeep={() => keep(choice)}
                             onSwap={suggestions.length ? () => swap(choice.course) : undefined}
                             onRemove={() => {
                                 setOpen(null);
                                 select(selected.filter((tag) => tag !== choice.course), `Removed ${choice.course}`);
                             }}
                             onClose={() => setOpen(null)}/>
            )}
            {registering && schedule && <RegisterSheet schedule={schedule} colorOf={colorOf} onClose={() => setRegistering(false)}/>}
        </div>
    );
}

/** Whether the student hasn't asked for anything better yet. */
const isRough = ({avoidEarly, bestProfessors, fewerDays, shortGaps, dayOff}: Preferences) =>
    !avoidEarly && !bestProfessors && !fewerDays && !shortGaps && dayOff === undefined;

type WeekProps = {
    schedule: Schedule;
    total: number;
    change: Change | undefined;
    titles: Map<string, string>;
    colorOf: Record<string, number>;
    preferences: Preferences;
    onAdjust: (preferences: Preferences) => void;
    onOpen: (course: string) => void;
    onRegister: () => void;
};

function Week({schedule, total, change, titles, colorOf, preferences, onAdjust, onOpen, onRegister}: WeekProps) {
    const {creditHours, warnings, unmetPreferences} = schedule;
    const {avoidEarly, bestProfessors, fewerDays, shortGaps} = preferences;
    const load = creditLoadNote(creditHours);
    const rough = isRough(preferences);
    const unmet = unmetPreferences.map((preference) => describeUnmet(preference, preferences));
    // A new request that couldn't be met matters more than what else changed.
    const known = change?.before.unmetPreferences.map((preference) => describeUnmet(preference, change.asked));
    const missed = unmet.find((text) => !known?.includes(text));
    // Without a change to talk about, such as after a refresh, what couldn't be met still shows.
    const note = !change || change.note === null ? unmet[0] ?? null
        : change.note ?? missed ?? describeChange(change.before, schedule);
    const count = `${total.toLocaleString("en")}${total >= MAX_COUNT ? "+" : ""}`;

    return (
        <>
            <h2 className={styles.heading}>
                {total === 1 ? "The only week that fits"
                    : rough ? "Here's a rough draft"
                        : avoidEarly && bestProfessors && fewerDays && shortGaps ? "Now that's a week!" : "Looking better!"}
            </h2>
            <p className={styles.result} aria-live={note ? "polite" : "off"}>
                {note ? <span key={note + JSON.stringify(preferences)}>{note}</span>
                    : total === 1 ? "These courses only work one way."
                        : rough ? `${count} weeks fit. Tap what you want and watch it get better.`
                            : "Tap more to keep improving it."}
            </p>
            {total > 1 && <Improvements schedule={schedule} preferences={preferences} onChange={onAdjust}/>}

            {warnings.length > 0 && (
                <ul className={styles.notes}>
                    {warnings.map((warning) => {
                        const about = "course" in warning ? warning.course : warning.courses[0];
                        return (
                            <li key={about + warning.type}>
                                <button type="button" onClick={() => onOpen(about)}>
                                    <Emoji code="26a0"/>
                                    <span>{"course" in warning && <strong>{warning.course} </strong>}{describeWarning(warning)}</span>
                                </button>
                            </li>
                        );
                    })}
                </ul>
            )}

            <WeekGrid schedule={schedule} titles={titles} colorOf={colorOf} previous={change?.before} onSelect={onOpen}/>

            {load && (
                <p className={styles.note}>
                    {load === "below_normal"
                        ? `${plural(creditHours, "credit")} usually needs the dean's approval. That's fine if you have it or you're graduating.`
                        : `${plural(creditHours, "credit")} usually needs approval.`}
                </p>
            )}
            {rough && total > 1 && <button type="button" className={styles.linkButton} onClick={onRegister}>Happy with this one? Register</button>}
        </>
    );
}

type WeekTrayProps = {
    rough: boolean;
    canRegister: boolean;
    onCourses: () => void;
    onImprove: () => void;
    onRegister: () => void;
};

function WeekTray({rough, canRegister, onCourses, onImprove, onRegister}: WeekTrayProps) {
    return (
        <div className={`${styles.tray} ${styles.trayButtons}`}>
            <button type="button" className={`${styles.secondaryButton} ${styles.phoneOnly}`} onClick={onCourses}>Courses</button>
            {canRegister && (rough ? (
                <button type="button" className={styles.magicButton} onClick={onImprove}><Emoji code="1fa84" size={24}/>Improve it all</button>
            ) : (
                <button type="button" className={styles.primaryButton} onClick={onRegister}>I'm happy, register</button>
            ))}
        </div>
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

const concerns = (warning: Warning, course: string) => "course" in warning ? warning.course === course : warning.courses.includes(course);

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

function describeUnmet(preference: UnmetPreference, {dayOff}: Preferences): string {
    switch (preference.type) {
        case "early":
            return "That's the closest we could get. Some classes still start before 9 AM.";
        case "day_off":
            return `${DAY_NAMES[dayOff ?? 0]} can't be free with these courses.`;
        case "professor":
            return `The ${preference.course} professor you kept doesn't fit.`;
    }
}
