import {useCallback, useEffect, useMemo, useRef, useState} from "react";
import {useLocation, useNavigate} from "react-router-dom";
import styles from "../styles/pages/schedule_maker.module.scss";
import {getDegreeCatalog, getScheduleCatalog} from "../api/schedule.ts";
import StartScreen from "../components/schedule/start_screen.tsx";
import WeekScreen from "../components/schedule/week_screen.tsx";
import LoadingSuspense from "../components/loading_suspense.tsx";
import PageMetadata from "../components/page_metadata.tsx";
import {estimateYear, type College, type Student} from "../lib/schedule/eligibility.ts";
import {NO_HISTORY, redo, remember, undo, type Week} from "../lib/schedule/history.ts";
import {loadPlanner, savePlanner, type Answers, type PlannerState, type PlannerStep} from "../lib/schedule/storage.ts";
import {withPlaceholders} from "../lib/schedule/open_courses.ts";
import {nextQuestion} from "../lib/schedule/questions.ts";
import {withFullTitles} from "../lib/schedule/titles.ts";
import {minorsFor, studiedDegree, tracksOf} from "../lib/schedule/tracks.ts";
import {CURRENT_CATALOG, findDegree, updateCodes, withoutInternships} from "../lib/schedule/catalogs.ts";
import type {DegreeCatalog} from "../typed/degree.ts";
import type {ScheduleCatalogAPI} from "../typed/schedule.ts";

// Room for the courses next to the week.
const WIDE_SCREEN = "(min-width: 1280px)";

const sameAnswers = (built: Answers | null, {campus, degree, since, track, minor, passed, credits}: PlannerState) =>
    JSON.stringify([built?.campus, built?.degree, built?.since, built?.track, built?.minor, built?.passed, built?.credits]) === JSON.stringify([campus, degree, since, track, minor, passed, credits]);

/** Loads the classes, and the requirements for students who started in a year. Null when there are no classes yet. */
async function loadCatalogs(since: number | null) {
    const [current, earlier, classes] = await Promise.all([
        getDegreeCatalog(), since && since !== CURRENT_CATALOG ? getDegreeCatalog(since) : null, getScheduleCatalog(),
    ]);
    if (classes === null || classes?.courses.length === 0) {
        return null;
    }
    if (!current || earlier === undefined || !classes) {
        return undefined;
    }
    const {degrees, offered} = updateCodes(earlier ?? current, current, classes);
    const catalogs = withoutInternships(degrees, current, withFullTitles(offered, {...current, courses: {...degrees.courses, ...current.courses}}));
    return {...catalogs, degrees: withPlaceholders(catalogs.degrees)};
}

export default function ScheduleMaker() {
    const [state, setState] = useState(loadPlanner);
    /** The requirements for the year the student started. */
    const [degrees, setDegrees] = useState<DegreeCatalog>();
    const [offered, setOffered] = useState<ScheduleCatalogAPI>();
    const [problem, setProblem] = useState<"connection" | "too_early" | null>(null);
    const [attempt, setAttempt] = useState(0);
    const [wide, setWide] = useState(() => window.matchMedia(WIDE_SCREEN).matches);
    const [opening, setOpening] = useState<"fill" | "pick" | null>(null);
    const [history, setHistory] = useState(NO_HISTORY);
    const latest = useRef(state);
    latest.current = state;
    const clearOpening = useCallback(() => setOpening(null), []);
    const topRef = useRef<HTMLDivElement>(null);
    const navigate = useNavigate();
    const location = useLocation();

    const update = (changes: Partial<PlannerState>) => setState((current) => ({...current, ...changes}));

    /** Changes the week in a way that can be undone. */
    const changeWeek = (changes: Partial<Week>) => {
        const before = latest.current;
        setHistory((current) => remember(current, before, {...before, ...changes}));
        update(changes);
    };
    const travel = (direction: typeof undo) => {
        const step = direction(history, state);
        if (step) {
            setHistory(step.history);
            update(step.week);
        }
    };

    useEffect(() => savePlanner(state), [state]);

    // The browser's back button goes to the answers, before it leaves the planner.
    useEffect(() => {
        const visited: PlannerStep | undefined = location.state?.step;
        if (visited) {
            setState((current) => current.step === visited ? current : {...current, step: visited});
        } else {
            navigate({search: location.search}, {replace: true, preventScrollReset: true, state: {step: loadPlanner().step}});
        }
    }, [location, navigate]);

    useEffect(() => {
        const screen = window.matchMedia(WIDE_SCREEN);
        const update = () => setWide(screen.matches);
        screen.addEventListener("change", update);
        return () => screen.removeEventListener("change", update);
    }, []);

    useEffect(() => {
        let cancelled = false;
        setProblem(null);
        loadCatalogs(latest.current.since).then((loaded) => {
            if (cancelled) return;
            setDegrees(loaded?.degrees);
            setOffered(loaded?.offered);
            setProblem(loaded ? null : loaded === null ? "too_early" : "connection");
            if (loaded) {
                const catalog = loaded.offered;
                // Courses picked for an earlier semester don't carry over, and neither do those that are gone.
                const tags = new Set(catalog.courses.map(({tag}) => tag));
                setState((current) => current.term === catalog.term && current.selected.every((tag) => tags.has(tag)) ? current : {
                    ...current,
                    term: catalog.term,
                    selected: current.term === catalog.term ? current.selected.filter((tag) => tags.has(tag)) : [],
                });
            }
        });
        return () => {
            cancelled = true;
        };
    }, [attempt]);

    /** Changes the year, and keeps the major when that year has it too. */
    const changeSince = async (since: number) => {
        const loaded = await loadCatalogs(since);
        if (!loaded) {
            setProblem("connection");
            return null;
        }
        const {degree, track, minor, passed} = latest.current;
        const same = findDegree(degree, loaded.degrees);
        const keeps = track === "" || (same && tracksOf(same).some(({name}) => name === track));
        const keepsMinor = minor === "" || (same && minorsFor(same, loaded.degrees).some(({name}) => name === minor));
        const changes = {since, track: keeps ? track : null, minor: keepsMinor ? minor : null, passed: same ? passed : null};
        setDegrees(loaded.degrees);
        setOffered(loaded.offered);
        update({...changes, degree: same?.id ?? null});
        return nextQuestion({...latest.current, ...changes}, same, loaded.degrees);
    };

    const degree = useMemo(() => {
        const major = degrees?.degrees.find(({id}) => id === state.degree);
        return major && degrees && studiedDegree(major, degrees, {track: state.track, minor: state.minor});
    }, [degrees, state.degree, state.track, state.minor]);
    const student = useMemo<Student>(() => ({
        campus: state.campus ?? undefined,
        college: degree?.college as College | undefined,
        year: state.passed && degrees
            ? estimateYear(state.passed.reduce((sum, tag) => sum + (degrees.courses[tag]?.[1] ?? 0), 0))
            : undefined,
    }), [state.campus, state.passed, degree, degrees]);

    const goTo = (step: PlannerStep, changes: Partial<PlannerState> = {}) => {
        update({...changes, step});
        navigate({search: location.search}, {preventScrollReset: true, state: {step}});
        topRef.current?.scrollIntoView();
    };

    const step = state.step === "week" && state.campus && (degree || !degrees) ? "week" : "start";
    const term = offered?.terms.find(({code}) => code === offered.term)?.name ?? "";
    const ready = state.selected.length > 0 && sameAnswers(state.built, state);

    /** Opens the week. What was picked before stays, as long as it still fits the answers. */
    const build = (next: "fill" | "pick") => {
        const {campus, degree, since, track, minor, passed, credits, built} = state;
        // Other answers need other courses. Only more credits can go on top of what's there.
        const starts = built?.campus !== campus || built?.degree !== degree || built?.since !== since || built?.track !== track || built?.minor !== minor
            || (next === "fill" && (credits < built.credits || JSON.stringify(passed) !== JSON.stringify(built.passed)));
        const selected = starts ? [] : state.selected.filter((tag) => !passed?.includes(tag));
        setOpening(ready ? null : next);
        if (!ready) {
            setHistory(NO_HISTORY);
        }
        goTo("week", {selected, built: {campus, degree, since, track, minor, passed, credits}, ...(!selected.length && {preferences: {}, registered: []})});
    };

    return (
        <>
            <PageMetadata
                title="UAEU Schedule Planner · SpaceRead"
                description="Pick your courses and get UAEU class schedules that fit together, with professor ratings from students."
                canonicalPath="/schedule"
            />
            <div className={styles.planner} data-wide ref={topRef}>
                {problem === "too_early" ? (
                    <div className={styles.message}>
                        <p>UAEU's next schedule isn't out yet. Come back once it is, and we'll build your week.</p>
                    </div>
                ) : problem ? (
                    <div className={styles.message} role="alert">
                        <p>We couldn't load the class schedule. Check your connection and try again.</p>
                        <button type="button" className={styles.secondaryButton} onClick={() => setAttempt(attempt + 1)}>Try again</button>
                    </div>
                ) : step === "start" ? (
                    <StartScreen term={term} catalog={degrees} state={state} ready={ready} onChange={update} onSince={changeSince}
                                 onBuild={() => build("fill")} onPick={() => build("pick")}/>
                ) : degree && degrees && offered ? (
                    <WeekScreen wide={wide} opening={opening} onOpened={clearOpening} term={term} degree={degree} catalog={degrees} offered={offered}
                                student={student} state={state} onChange={update} onWeek={changeWeek}
                                onUndo={history.past.length ? () => travel(undo) : undefined} onRedo={history.future.length ? () => travel(redo) : undefined}
                                onEdit={() => goTo("start")}/>
                ) : <LoadingSuspense height={"400px"}/>}
            </div>
        </>
    );
}
