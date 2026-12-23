import {useEffect, useMemo, useRef, useState} from "react";
import {useLocation, useNavigate} from "react-router-dom";
import styles from "../styles/pages/schedule_maker.module.scss";
import {getDegreeCatalog, getScheduleCatalog} from "../api/schedule.ts";
import PassedStep from "../components/schedule/passed_step.tsx";
import PlanStep from "../components/schedule/plan_step.tsx";
import SetupStep from "../components/schedule/setup_step.tsx";
import StepNav from "../components/schedule/step_nav.tsx";
import WelcomeStep from "../components/schedule/welcome_step.tsx";
import LoadingSuspense from "../components/loading_suspense.tsx";
import PageMetadata from "../components/page_metadata.tsx";
import {estimateYear, type College, type Student} from "../lib/schedule/eligibility.ts";
import {loadPlanner, savePlanner, type PlannerState, type PlannerStep} from "../lib/schedule/storage.ts";
import {withFullTitles} from "../lib/schedule/titles.ts";
import type {DegreeCatalog} from "../typed/degree.ts";
import type {ScheduleCatalogAPI} from "../typed/schedule.ts";

// Phones split the last step in two.
const STEPS: {step: PlannerStep; name: string}[] = [{step: "setup", name: "Major"}, {step: "passed", name: "Passed"}, {step: "courses", name: "Courses"}, {step: "schedules", name: "Week"}];
const WIDE_STEPS = [...STEPS.slice(0, 2), {...STEPS[2], name: "Your week"}];
// Same width as in schedule_maker.module.scss.
const WIDE_SCREEN = "(min-width: 1200px)";

const EMPTY_WEEK: Partial<PlannerState> = {selected: [], preferences: {}, registered: []};

export default function ScheduleMaker() {
    const [state, setState] = useState(loadPlanner);
    const [degrees, setDegrees] = useState<DegreeCatalog>();
    const [offered, setOffered] = useState<ScheduleCatalogAPI>();
    const [failed, setFailed] = useState(false);
    const [attempt, setAttempt] = useState(0);
    const [wide, setWide] = useState(() => window.matchMedia(WIDE_SCREEN).matches);
    const topRef = useRef<HTMLDivElement>(null);
    const navigate = useNavigate();
    const location = useLocation();

    const update = (changes: Partial<PlannerState>) => setState((current) => ({...current, ...changes}));

    useEffect(() => savePlanner(state), [state]);

    // The browser's back button goes through the steps, before it leaves the planner.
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
        setFailed(false);
        Promise.all([getDegreeCatalog(), getScheduleCatalog()]).then(([degreeCatalog, catalog]) => {
            if (cancelled) return;
            setDegrees(degreeCatalog);
            setOffered(catalog && degreeCatalog && withFullTitles(catalog, degreeCatalog));
            setFailed(!degreeCatalog || !catalog);
            if (catalog) {
                // Courses picked for an earlier semester don't carry over.
                setState((current) => current.term === catalog.term ? current : {
                    ...current,
                    term: catalog.term,
                    selected: [],
                    step: current.step === "schedules" ? "courses" : current.step,
                });
            }
        });
        return () => {
            cancelled = true;
        };
    }, [attempt]);

    const degree = degrees?.degrees.find(({id}) => id === state.degree);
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

    const step = state.step === "welcome" ? "welcome" : !state.campus || !degree ? "setup"
        : state.step === "schedules" && (wide || !state.selected.length) ? "courses" : state.step;
    // Both halves of the last step stay on the page while phones go between them.
    const screen = step === "schedules" ? "courses" : step;
    const isReady = (later: PlannerStep) => Boolean(state.campus && degree) && (later === "passed" ? state.passed !== null : state.selected.length > 0);
    const term = offered?.terms.find(({code}) => code === offered.term)?.name ?? "";

    return (
        <>
            <PageMetadata
                title="UAEU Schedule Planner · SpaceRead"
                description="Pick your courses and get UAEU class schedules that fit together, with professor ratings from students."
                noIndex
            />
            <div className={styles.planner} data-wide ref={topRef}>
                <div className={styles.topBar}>
                    <h1>Schedule planner</h1>
                    {step !== "welcome" && <StepNav steps={wide ? WIDE_STEPS : STEPS} current={step} isReady={isReady} onStep={goTo}/>}
                </div>

                {step !== "welcome" && (!degrees || !offered) ? (
                    failed ? (
                        <div className={styles.message} role="alert">
                            <p>We couldn't load the class schedule. Check your connection and try again.</p>
                            <button type="button" className={styles.secondaryButton}
                                    onClick={() => setAttempt(attempt + 1)}>Try again</button>
                        </div>
                    ) : <LoadingSuspense height={"400px"}/>
                ) : (
                    <div key={screen} className={styles.stepContent}>
                        {/* Every run starts with an empty week. */}
                        {step === "welcome" && <WelcomeStep onNext={() => goTo("setup", EMPTY_WEEK)}/>}
                        {step === "setup" && degrees && (
                            <SetupStep term={term} degrees={degrees.degrees} state={state} onNext={() => goTo("passed")}
                                       // Courses are picked for one student, so they don't carry over to another.
                                       onChange={(changes) => update({...changes, ...EMPTY_WEEK})}/>
                        )}
                        {step === "passed" && degree && degrees && (
                            <PassedStep degree={degree} catalog={degrees} passed={state.passed ?? []}
                                        onChange={(passed) => update({passed})}
                                        onNext={() => goTo("courses", {passed: state.passed ?? []})}
                                        onSkip={() => goTo("courses", {passed: null})}/>
                        )}
                        {screen === "courses" && degree && degrees && offered && (
                            <PlanStep view={step === "schedules" ? "schedules" : "courses"} term={term} degree={degree} catalog={degrees} offered={offered}
                                      student={student} state={state} onChange={update} onView={goTo}/>
                        )}
                    </div>
                )}
            </div>
        </>
    );
}
