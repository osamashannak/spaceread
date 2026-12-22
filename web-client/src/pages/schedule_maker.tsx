import {useEffect, useMemo, useRef, useState} from "react";
import styles from "../styles/pages/schedule_maker.module.scss";
import {getDegreeCatalog, getScheduleCatalog} from "../api/schedule.ts";
import PassedStep from "../components/schedule/passed_step.tsx";
import PlanStep from "../components/schedule/plan_step.tsx";
import SetupStep from "../components/schedule/setup_step.tsx";
import WelcomeStep from "../components/schedule/welcome_step.tsx";
import LoadingSuspense from "../components/loading_suspense.tsx";
import PageMetadata from "../components/page_metadata.tsx";
import PageTitle from "../components/page_title.tsx";
import {estimateYear, type College, type Student} from "../lib/schedule/eligibility.ts";
import {loadPlanner, savePlanner, type PlannerState, type PlannerStep} from "../lib/schedule/storage.ts";
import {withFullTitles} from "../lib/schedule/titles.ts";
import type {DegreeCatalog} from "../typed/degree.ts";
import type {ScheduleCatalogAPI} from "../typed/schedule.ts";

// Phones split the last step in two. Same width as in schedule_maker.module.scss.
const STEPS: PlannerStep[] = ["setup", "passed", "courses"];
const WIDE_SCREEN = "(min-width: 1200px)";

export default function ScheduleMaker() {
    const [state, setState] = useState(loadPlanner);
    const [degrees, setDegrees] = useState<DegreeCatalog>();
    const [offered, setOffered] = useState<ScheduleCatalogAPI>();
    const [failed, setFailed] = useState(false);
    const [attempt, setAttempt] = useState(0);
    const [wide, setWide] = useState(() => window.matchMedia(WIDE_SCREEN).matches);
    const topRef = useRef<HTMLDivElement>(null);

    const update = (changes: Partial<PlannerState>) => setState((current) => ({...current, ...changes}));

    useEffect(() => savePlanner(state), [state]);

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
        topRef.current?.scrollIntoView();
    };

    const step = state.step === "welcome" ? "welcome" : !state.campus || !degree ? "setup"
        : state.step === "schedules" && (wide || !state.selected.length) ? "courses" : state.step;
    const current = step === "schedules" ? STEPS.length : STEPS.indexOf(step);
    const previous = STEPS[current - 1] ?? "welcome";
    const progress = Math.min(current + 1, STEPS.length);
    const term = offered?.terms.find(({code}) => code === offered.term)?.name ?? "";

    return (
        <>
            <PageMetadata
                title="UAEU Schedule Planner · SpaceRead"
                description="Pick your courses and get UAEU class schedules that fit together, with professor ratings from students."
                noIndex
            />
            <div className={styles.planner} data-wide ref={topRef}>
                <div className={styles.pageTitle}><PageTitle text="Schedule planner"/></div>

                {step === "welcome" ? (
                    <div className={styles.stepContent}><WelcomeStep onNext={() => goTo("setup")}/></div>
                ) : !degrees || !offered ? (
                    failed ? (
                        <div className={styles.message} role="alert">
                            <p>We couldn't load the class schedule. Check your connection and try again.</p>
                            <button type="button" className={styles.secondaryButton}
                                    onClick={() => setAttempt(attempt + 1)}>Try again</button>
                        </div>
                    ) : <LoadingSuspense height={"400px"}/>
                ) : (
                    <>
                        <div className={styles.progress}>
                            <button type="button" className={styles.back} aria-label="Back"
                                    onClick={() => goTo(previous)}>←</button>
                            <div className={styles.track} role="progressbar" aria-label="Progress" aria-valuemin={1}
                                 aria-valuemax={STEPS.length} aria-valuenow={progress}>
                                <span style={{width: `${progress / STEPS.length * 100}%`}}/>
                            </div>
                        </div>

                        <div key={progress} className={styles.stepContent}>
                            {step === "setup" && (
                                <SetupStep term={term} degrees={degrees.degrees} state={state} onChange={update}
                                           // Every run starts with an empty week.
                                           onNext={() => goTo("passed", {selected: [], preferences: {}, registered: []})}/>
                            )}
                            {step === "passed" && degree && (
                                <PassedStep degree={degree} catalog={degrees} passed={state.passed ?? []}
                                            onChange={(passed) => update({passed})}
                                            onNext={() => goTo("courses", {passed: state.passed ?? []})}
                                            onSkip={() => goTo("courses", {passed: null})}/>
                            )}
                            {(step === "courses" || step === "schedules") && degree && (
                                <PlanStep view={step} term={term} degree={degree} catalog={degrees} offered={offered} student={student}
                                          state={state} onChange={update} onView={goTo}/>
                            )}
                        </div>
                    </>
                )}
            </div>
        </>
    );
}
