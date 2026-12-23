import {useEffect, useMemo, useRef, useState} from "react";
import styles from "../../styles/pages/schedule_maker.module.scss";
import {getScheduleSections} from "../../api/schedule.ts";
import CoursePicker from "./course_picker.tsx";
import CourseSheet from "./course_sheet.tsx";
import Collapse from "./collapse.tsx";
import Dock from "./dock.tsx";
import Emoji from "./emoji.tsx";
import Icon from "./icon.tsx";
import Improvements from "./improvements.tsx";
import MiniWeek from "./mini_week.tsx";
import RegisterSheet from "./register_sheet.tsx";
import Sheet from "./sheet.tsx";
import {useClosing} from "./use_closing.ts";
import WeekGrid from "./week_grid.tsx";
import {describeChange} from "../../lib/schedule/changes.ts";
import type {Choice} from "../../lib/schedule/choices.ts";
import {COLLEGES, shortDegreeName} from "../../lib/schedule/colleges.ts";
import type {Student} from "../../lib/schedule/eligibility.ts";
import {courseColors, DAY_NAMES, listNames, plural} from "../../lib/schedule/format.ts";
import {isTooEarly, remainingNeeds, suggestionOrder} from "../../lib/schedule/needs.ts";
import {MAX_COUNT, planSchedule, type Conflict, type Schedule, type Warning} from "../../lib/schedule/planner.ts";
import type {Preferences} from "../../lib/schedule/search.ts";
import type {Week as WeekState} from "../../lib/schedule/history.ts";
import type {PlannerState} from "../../lib/schedule/storage.ts";
import {pickFittingCourses} from "../../lib/schedule/suggest.ts";
import type {Degree, DegreeCatalog} from "../../typed/degree.ts";
import type {ScheduleCatalogAPI, ScheduleSectionAPI} from "../../typed/schedule.ts";

// The most the schedule API accepts, and more than anyone can register for.
const MAX_COURSES = 12;
// How many suggestions are compared at once, to find the ones that add up.
const MAX_CHOICES = 2 * MAX_COURSES;
// A total this close is as good as it gets, since most courses are 3 credits.
const CLOSE = 2;
// Fewer needs an approval.
const MINIMUM = 12;
// Most weeks are ready sooner than this, and a loading message would only flash by.
const SLOW = 400;

/** What the last change replaced, to show what moved. A null note says nothing about it. */
interface Change {
    before: Schedule | undefined;
    note?: string | null;
}

type WeekScreenProps = {
    /** Whether courses fit next to the week. */
    wide: boolean;
    /** What to do first: pick courses for the student, or let them pick. */
    opening: "fill" | "pick" | null;
    onOpened: () => void;
    term: string;
    degree: Degree;
    catalog: DegreeCatalog;
    offered: ScheduleCatalogAPI;
    student: Student;
    state: PlannerState;
    onChange: (changes: Partial<PlannerState>) => void;
    /** Changes the week in a way that can be undone. */
    onWeek: (changes: Partial<WeekState>) => void;
    /** Missing when there is nothing to undo or redo. */
    onUndo?: () => void;
    onRedo?: () => void;
    /** Goes back to the answers. */
    onEdit: () => void;
};

/** The week, with everything that can be done to it. It updates with every change. */
export default function WeekScreen({wide, opening, onOpened, term, degree, catalog, offered, student, state, onChange, onWeek, onUndo, onRedo, onEdit}: WeekScreenProps) {
    const {selected, credits, preferences} = state;
    const [loaded, setLoaded] = useState<{courses: string[]; sections: ScheduleSectionAPI[]; colors: Record<string, number>}>();
    const [failed, setFailed] = useState(false);
    const [attempt, setAttempt] = useState(0);
    const [change, setChange] = useState<Change>();
    const [filling, setFilling] = useState(false);
    const [notice, setNotice] = useState<string | null>(null);
    const [slow, setSlow] = useState(false);
    const [open, setOpen] = useState<Choice | null>(null);
    const [registering, setRegistering] = useState(false);
    const [adding, setAdding] = useState(opening === "pick" || (!opening && !selected.length));
    // Courses the student swapped away, so they don't come right back.
    const swappedAway = useRef(new Set<string>());
    const latest = useRef(selected);
    latest.current = selected;

    const titles = useMemo(() => new Map(offered.courses.map(({tag, title}) => [tag, title])), [offered]);
    const creditsByTag = useMemo(() => new Map(offered.courses.map(({tag, credit_hours}) => [tag, credit_hours])), [offered]);
    const colorOf = useMemo(() => courseColors(selected, state.colors), [selected, state.colors]);
    const passed = useMemo(() => state.passed && new Set(state.passed), [state.passed]);
    const needs = useMemo(() => remainingNeeds({degree, catalog, offered, student, passed}), [degree, catalog, offered, student, passed]);
    const suggestions = useMemo(() => suggestionOrder(needs, passed), [needs, passed]);
    // The courses that nothing could be added to anymore.
    const [fullest, setFullest] = useState<string[]>();
    const hoursOf = (courses: string[]) => courses.reduce((sum, tag) => sum + (creditsByTag.get(tag) ?? 0), 0);

    useEffect(() => {
        let cancelled = false;
        setFailed(false);
        getScheduleSections(offered.term, selected).then((sections) => {
            if (cancelled) return;
            // The last week stays up until the new one is ready.
            setLoaded(sections && {courses: selected, sections, colors: colorOf});
            setFailed(!sections);
        });
        return () => {
            cancelled = true;
        };
    }, [offered.term, selected, colorOf, attempt]);

    const plan = useMemo(
        () => loaded?.courses.length && selected.length ? planSchedule({...loaded, student, preferences, draft: true}) : undefined,
        [loaded, selected.length, student, preferences],
    );
    const schedule = plan?.schedule ?? undefined;
    const waiting = selected.length > 0 && !plan && !failed;

    useEffect(() => {
        setSlow(false);
        if (waiting) {
            const timer = setTimeout(() => setSlow(true), SLOW);
            return () => clearTimeout(timer);
        }
    }, [waiting]);

    const select = (next: string[], note: string | null = null, save = onWeek) => {
        setNotice(null);
        setChange(schedule || note ? {before: schedule, note} : undefined);
        // An empty week is a fresh start.
        save({selected: next, colors: courseColors(next, colorOf), ...(!next.length && {preferences: {}})});
    };
    const adjust = (next: Preferences, note?: string) => {
        setChange(schedule && {before: schedule, note});
        onWeek({preferences: next});
    };
    /** Shows what moved, but there is no need to say what the student just did. */
    const travel = (go: () => void) => {
        setNotice(null);
        setChange(schedule && {before: schedule, note: null});
        go();
    };

    const shortcut = useRef<(event: KeyboardEvent) => void>(undefined);
    shortcut.current = (event) => {
        const key = event.key.toLowerCase();
        const typing = event.target instanceof HTMLInputElement;
        if (!(event.ctrlKey || event.metaKey) || event.altKey || typing || open || registering || (key !== "z" && key !== "y")) {
            return;
        }
        const go = key === "y" || event.shiftKey ? onRedo : onUndo;
        event.preventDefault();
        if (go) {
            travel(go);
        }
    };
    useEffect(() => {
        const listen = (event: KeyboardEvent) => shortcut.current?.(event);
        window.addEventListener("keydown", listen);
        return () => window.removeEventListener("keydown", listen);
    }, []);

    const toggle = (tag: string, others: string[] = []) => {
        const rest = selected.filter((other) => other !== tag && !others.includes(other));
        if (selected.includes(tag)) {
            select(selected.filter((other) => other !== tag));
        } else if (rest.length < MAX_COURSES) {
            select([...rest, tag]);
        } else {
            setNotice(`You can plan up to ${MAX_COURSES} courses at once.`);
        }
    };

    /** Adds suggested courses that fit, up to the credit hours. Undefined when their times can't be loaded. */
    const addFitting = async (courses: string[], goal: number, skip?: ReadonlySet<string>) => {
        const needsLeft = remainingNeeds({degree, catalog, offered, student, passed, taking: courses});
        const candidates = suggestionOrder(needsLeft, passed, courses).filter(({tag}) => !courses.includes(tag) && !skip?.has(tag));
        let picked = courses;
        const batches = [false, true].flatMap((early) => {
            const some = candidates.filter(({tag}) => isTooEarly(tag, passed) === early);
            return Array.from({length: Math.ceil(some.length / MAX_CHOICES)}, (_, i) => ({early, batch: some.slice(i * MAX_CHOICES, (i + 1) * MAX_CHOICES)}));
        });
        for (const {early, batch} of batches) {
            const hours = hoursOf(picked);
            // Advanced courses aren't worth it for a credit or two.
            if (hours >= goal || picked.length >= MAX_COURSES || (early && hours >= goal - CLOSE && hours >= Math.min(goal, MINIMUM))) {
                break;
            }
            // The API sends a few courses at a time.
            const loaded = await Promise.all([picked, batch.slice(0, MAX_COURSES).map(({tag}) => tag), batch.slice(MAX_COURSES).map(({tag}) => tag)]
                .map((tags) => getScheduleSections(offered.term, tags)));
            const sections = loaded.flatMap((some) => some ?? []);
            if (loaded.includes(undefined)) {
                return undefined;
            }
            picked = pickFittingCourses(batch, sections, student, picked, goal).slice(0, MAX_COURSES);
        }
        return picked;
    };

    /** Under the title of the week, or in the list while there is no week. */
    const say = (note: string) => {
        if (schedule) {
            setChange({before: schedule, note});
        } else {
            setNotice(note);
            setAdding(true);
        }
    };

    const fill = async (first = false) => {
        setNotice(null);
        setFilling(true);
        const picked = await addFitting(selected, credits);
        setFilling(false);
        if (latest.current !== selected) {
            return;
        }
        if (!picked) {
            say("We couldn't load the class times. Try again.");
            return;
        }
        // The first week is where undo ends.
        const off = hoursOf(picked) - credits;
        const short = off < 0;
        const labs = offered.courses.filter(({tag, credit_hours}) => credit_hours === 1 && picked.includes(tag) && !selected.includes(tag));
        const note = !off ? null
            : off > 0 && labs.length ? `That's ${hoursOf(picked)} credits, so the lab comes with its class.`
            : Math.abs(off) <= CLOSE ? `That's the closest to ${credits} credits with open seats.` : "That's all that fits with open seats.";
        select(picked, note, first ? onChange : onWeek);
        setFullest(short ? picked : undefined);
        if (!picked.length) {
            say("Nothing with open seats fits. You can still pick a full course.");
        }
    };

    const fillFirst = useRef(fill);
    fillFirst.current = fill;
    useEffect(() => {
        if (opening === "fill") {
            fillFirst.current(true);
        }
        onOpened();
    }, [opening, onOpened]);

    const {closing, close: closeSheet} = useClosing(() => {
        setOpen(null);
        setRegistering(false);
        if (!wide) {
            setAdding(false);
        }
    });

    const swap = async (course: string) => {
        closeSheet();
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
            setChange({before: schedule, note: picked ? "No other suggested course fits here" : "We couldn't load the class times. Try again."});
        }
    };

    // A course that was just removed keeps its details until they're out of sight.
    const choice = open && (schedule?.choices.find(({course}) => course === open.course) ?? open);
    const kept = preferences.keepProfessors ?? {};
    const keep = ({course, professor}: Choice) => {
        const {[course]: current, ...others} = kept;
        const release = current === professor || !professor;
        adjust(
            {...preferences, keepProfessors: release ? others : {...others, [course]: professor}},
            release ? `${course} can change professor again` : `Keeping this professor for ${course}`,
        );
    };

    /** One thing at a time: enough courses first, then a better week. */
    const nextStep = () => {
        if (selected.length && !schedule) {
            return null;
        }
        if (suggestions.length && selected !== fullest && hoursOf(selected) < credits) {
            return "fill";
        }
        return !selected.length ? null : isRough(preferences) && (plan?.total ?? 0) > 1 ? "improve" : "register";
    };

    const major = shortDegreeName(degree.name);
    const picker = (
        <CoursePicker term={term} offered={offered} student={student} passed={passed} needs={needs} selected={selected} colorOf={colorOf}
                      notice={notice} onToggle={toggle} onClose={wide ? () => setAdding(false) : closeSheet}/>
    );

    return (
        <section className={styles.week} aria-label="Your week" aria-busy={waiting || filling} data-adding={adding && wide}>
            {wide && (
                <aside className={styles.panel} aria-label="Add a course" inert={!adding}>
                    <div>{picker}</div>
                </aside>
            )}
            <div className={styles.weekMain}>
                <h1 className={styles.hidden}>Schedule planner</h1>
                <div className={styles.answers}>
                    <button type="button" className={styles.you} aria-label={`${major}, ${plural(hoursOf(selected), "credit")}. Change your answers`} onClick={onEdit}>
                        <Emoji code={COLLEGES.find(({college}) => college === degree.college)?.emoji ?? "1f393"} size={18}/>
                        <span>{major}</span><span className={styles.total}>{plural(hoursOf(selected), "credit")}</span><Icon name="pencil" size={14}/>
                    </button>
                    <div className={styles.history}>
                        <button type="button" aria-label="Undo" title="Undo" disabled={!onUndo} onClick={() => onUndo && travel(onUndo)}><Icon name="undo"/></button>
                        <button type="button" aria-label="Redo" title="Redo" disabled={!onRedo} onClick={() => onRedo && travel(onRedo)}><Icon name="redo"/></button>
                        {selected.length > 0 && <button type="button" className={styles.linkButton} onClick={() => select([])}>Clear all</button>}
                    </div>
                </div>
                {failed ? (
                    <div className={styles.message} role="alert">
                        <p>We couldn't load the class times. Check your connection and try again.</p>
                        <button type="button" className={styles.secondaryButton} onClick={() => setAttempt(attempt + 1)}>Try again</button>
                    </div>
                ) : (
                    <>
                        {plan?.unavailable.map(({course, reason}) => (
                            <div key={course} className={styles.warningBox}>
                                <span>
                                    <strong>{course}</strong> {reason === "other_campus" ? `is only for ${student.campus === "female" ? "male" : "female"} students` : "isn't offered"} in {term}, so we planned without it.
                                </span>
                                <button type="button" className={styles.linkButton} onClick={() => toggle(course)}>Remove</button>
                            </div>
                        ))}
                        {plan?.conflict ? (
                            <ConflictMessage conflict={plan.conflict} onDrop={(courses) => select(selected.filter((tag) => !courses.includes(tag)))}/>
                        ) : (
                            <Week schedule={schedule} total={plan?.total ?? 0} daysOff={plan?.daysOff ?? []} busy={slow || (filling && !selected.length)}
                                  change={change} titles={titles} colorOf={loaded?.colors ?? colorOf} preferences={preferences}
                                  onAdjust={adjust} onOpen={setOpen}/>
                        )}
                    </>
                )}
                <Dock selected={selected} colorOf={colorOf} adding={adding} filling={filling}
                      left={credits - hoursOf(selected)} action={nextStep()}
                      onAdd={() => setAdding(!adding)} onRemove={toggle} onFill={() => fill()}
                      onImprove={() => adjust({...preferences, avoidEarly: true, bestProfessors: true, fewerDays: true, shortGaps: true})}
                      onRegister={() => setRegistering(true)}/>
            </div>

            {!wide && adding && (
                <Sheet bare title="Add a course" closing={closing} onClose={closeSheet}>
                    {picker}
                    <div className={styles.sheetEnd}>
                        <button type="button" className={styles.weekButton} data-conflict={Boolean(plan?.conflict)} onClick={closeSheet}>
                            <MiniWeek schedule={schedule} colorOf={colorOf}/>
                            <span>
                                {plan?.conflict ? "These don't fit together" : "See my week"}
                                {selected.length > 0 && <small>{plan?.conflict ? "Tap to fix it" : plural(hoursOf(selected), "credit")}</small>}
                            </span>
                            <Icon name="chevron" size={22}/>
                        </button>
                    </div>
                </Sheet>
            )}

            {choice && (
                <CourseSheet choice={choice} title={titles.get(choice.course) ?? choice.main.title}
                             color={loaded?.colors[choice.course]}
                             notes={(schedule?.warnings ?? []).filter((warning) => concerns(warning, choice.course)).map(describeWarning)}
                             kept={kept[choice.course] !== undefined && kept[choice.course] === choice.professor} onKeep={() => keep(choice)}
                             onSwap={suggestions.length ? () => swap(choice.course) : undefined}
                             onRemove={() => {
                                 closeSheet();
                                 select(selected.filter((tag) => tag !== choice.course), `Removed ${choice.course}`);
                             }}
                             closing={closing} onClose={closeSheet}/>
            )}
            {registering && schedule && <RegisterSheet schedule={schedule} titles={titles} colorOf={colorOf} added={state.registered}
                                                         onAdded={(registered) => onChange({registered})} closing={closing} onClose={closeSheet}/>}
        </section>
    );
}

/** Whether the student hasn't asked for anything better yet. */
const isRough = ({avoidEarly, bestProfessors, fewerDays, shortGaps, dayOff}: Preferences) =>
    !avoidEarly && !bestProfessors && !fewerDays && !shortGaps && dayOff === undefined;

type WeekProps = {
    /** Missing while there are no courses, or while they load. */
    schedule: Schedule | undefined;
    total: number;
    daysOff: number[];
    /** Whether it takes long enough to say so. */
    busy: boolean;
    change: Change | undefined;
    titles: Map<string, string>;
    colorOf: Record<string, number>;
    preferences: Preferences;
    onAdjust: (preferences: Preferences) => void;
    onOpen: (choice: Choice) => void;
};

function Week({schedule, total, daysOff, busy, change, titles, colorOf, preferences, onAdjust, onOpen}: WeekProps) {
    const {choices = [], warnings = [], unmetPreferences = []} = schedule ?? {};
    const {avoidEarly, bestProfessors, fewerDays, shortGaps, dayOff} = preferences;
    const [picking, setPicking] = useState(false);
    const [refused, setRefused] = useState<{day: number; times: number}>();
    const rough = isRough(preferences);
    const fixed = total === 1;
    // The buttons already show how early the week starts, and why a day can't be free.
    const lost = unmetPreferences.flatMap((unmet) => unmet.type === "professor" ? [`The ${unmet.course} professor you kept doesn't fit.`] : []);
    const note = schedule && change && change.note !== null ? change.note ?? (change.before ? describeChange(change.before, schedule) : null) : null;
    // Either the day that was just tapped, or one that worked until the courses changed.
    const impossible = refused?.day ?? (schedule && dayOff !== undefined && !daysOff.includes(dayOff) ? dayOff : undefined);

    const applyChange = (next: Preferences) => {
        setRefused(undefined);
        onAdjust(next);
    };
    const pickDay = (day: number) => {
        if (day !== dayOff && !daysOff.includes(day)) {
            setRefused({day, times: (refused?.times ?? 0) + 1});
            return;
        }
        setPicking(false);
        applyChange({...preferences, dayOff: day === dayOff ? undefined : day});
    };

    return (
        <>
            <div className={styles.weekTop}>
                <div>
                    <h2 className={styles.heading}>
                        {!schedule ? (busy ? "Building your week…" : "Your week")
                            : fixed ? "The only week that fits"
                                : rough ? "Here's your week"
                                    : avoidEarly && bestProfessors && fewerDays && shortGaps ? "Now that's a week!" : "Looking better!"}
                    </h2>
                    <p className={styles.result} aria-live={note ? "polite" : "off"}>
                        <span key={note ?? ""}>
                            {note ?? (!schedule ? !busy && "Add a course and it shows up here."
                                : fixed ? "These courses only work one way."
                                    : rough ? "Tap what you want and watch it get better."
                                        : "Tap more to keep improving it.")}
                        </span>
                    </p>
                </div>
                <Improvements schedule={schedule} fixed={fixed} daysOff={daysOff} preferences={preferences}
                              picking={picking && Boolean(schedule) && !fixed} onPicking={setPicking} onChange={applyChange}/>
            </div>

            <Collapse open={warnings.length + lost.length > 0}>
                <ul className={styles.notes}>
                    {lost.map((text) => <li key={text}><p><Emoji code="26a0"/>{text}</p></li>)}
                    {warnings.map((warning) => {
                        const about = choices.find(({course}) => concerns(warning, course));
                        return (
                            <li key={about?.course + warning.type}>
                                <button type="button" onClick={() => about && onOpen(about)}>
                                    <Emoji code="26a0"/>
                                    <span>{"course" in warning && <strong>{warning.course} </strong>}{describeWarning(warning)}</span>
                                </button>
                            </li>
                        );
                    })}
                </ul>
            </Collapse>

            <div className={styles.gridBox}>
                {impossible !== undefined && (
                    <p key={`${impossible} ${refused?.times}`} className={styles.toast} role="status">
                        <Emoji code="1f6ab" size={20}/>{DAY_NAMES[impossible]} can't be free with these courses.
                    </p>
                )}
                <WeekGrid schedule={schedule} previous={change?.before} titles={titles} colorOf={colorOf} onSelect={onOpen}
                          dayPicker={picking && schedule && !fixed ? {possible: daysOff, current: dayOff, onPick: pickDay} : null}/>
            </div>
        </>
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
