import {useEffect, useMemo, useRef, useState} from "react";
import styles from "../styles/pages/schedule_maker.module.scss";
import {getDegreeCatalog, getScheduleCatalog} from "../api/schedule.ts";
import CoursesStep from "../components/schedule/courses_step.tsx";
import PassedStep from "../components/schedule/passed_step.tsx";
import SchedulesStep from "../components/schedule/schedules_step.tsx";
import SetupStep from "../components/schedule/setup_step.tsx";
import LoadingSuspense from "../components/loading_suspense.tsx";
import PageMetadata from "../components/page_metadata.tsx";
import PageTitle from "../components/page_title.tsx";
import {estimateYear, type College, type Student} from "../lib/schedule/eligibility.ts";
import {loadPlanner, savePlanner, type PlannerState, type PlannerStep} from "../lib/schedule/storage.ts";
import type {DegreeCatalog} from "../typed/degree.ts";
import type {ScheduleCatalogAPI} from "../typed/schedule.ts";

const STEPS: {step: PlannerStep; label: string}[] = [
    {step: "setup", label: "About you"},
    {step: "passed", label: "Passed"},
    {step: "courses", label: "Courses"},
    {step: "schedules", label: "Schedule"},
];

export default function ScheduleMaker() {
    const [state, setState] = useState(loadPlanner);
    const [degrees, setDegrees] = useState<DegreeCatalog>();
    const [offered, setOffered] = useState<ScheduleCatalogAPI>();
    const [failed, setFailed] = useState(false);
    const [attempt, setAttempt] = useState(0);
    const topRef = useRef<HTMLDivElement>(null);

    const update = (changes: Partial<PlannerState>) => setState((current) => ({...current, ...changes}));

    useEffect(() => savePlanner(state), [state]);

    useEffect(() => {
        let cancelled = false;
        setFailed(false);
        Promise.all([getDegreeCatalog(), getScheduleCatalog()]).then(([degreeCatalog, catalog]) => {
            if (cancelled) return;
            setDegrees(degreeCatalog);
            setOffered(catalog);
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

    // The passed courses step needs a degree to list courses from.
    const steps = STEPS.filter(({step}) => step !== "passed" || degree);
    const step = !state.campus ? "setup" : state.step === "passed" && !degree ? "courses" : state.step;
    const current = steps.findIndex((item) => item.step === step);
    const term = offered?.terms.find(({code}) => code === offered.term)?.name ?? "";

    return (
        <>
            <PageMetadata
                title="UAEU Schedule Planner · SpaceRead"
                description="Pick your courses and get UAEU class schedules that fit together, with professor ratings from students."
                noIndex
            />
            <div className={styles.planner} ref={topRef}>
                <PageTitle text="Schedule planner"/>

                {!degrees || !offered ? (
                    failed ? (
                        <div className={styles.message} role="alert">
                            <p>We couldn't load the class schedule. Check your connection and try again.</p>
                            <button type="button" className={styles.secondaryButton}
                                    onClick={() => setAttempt(attempt + 1)}>Try again</button>
                        </div>
                    ) : <LoadingSuspense height={"400px"}/>
                ) : (
                    <>
                        <nav className={styles.steps} aria-label="Planner steps">
                            {steps.map(({step: target, label}, index) => (
                                <button key={target} type="button"
                                        className={`${styles.step} ${index <= current ? styles.stepDone : ""}`}
                                        aria-current={index === current ? "step" : undefined}
                                        disabled={target !== "setup" && !state.campus || target === "schedules" && !state.selected.length}
                                        onClick={() => goTo(target)}>
                                    {label}
                                </button>
                            ))}
                        </nav>

                        <div key={step} className={styles.stepContent}>
                            {step === "setup" && (
                                <SetupStep term={term} degrees={degrees.degrees} state={state} onChange={update}
                                           onNext={() => goTo("passed")} onSkip={() => goTo("courses")}/>
                            )}
                            {step === "passed" && degree && (
                                <PassedStep degree={degree} catalog={degrees} passed={state.passed ?? []}
                                            onChange={(passed) => update({passed})}
                                            onNext={() => goTo("courses", {passed: state.passed ?? []})}
                                            onSkip={() => goTo("courses", {passed: null})}/>
                            )}
                            {step === "courses" && (
                                <CoursesStep term={term} degree={degree} catalog={degrees} offered={offered} student={student}
                                             passed={state.passed} selected={state.selected}
                                             onChange={(selected) => update({selected})}
                                             onNext={() => goTo("schedules")}/>
                            )}
                            {step === "schedules" && (
                                <SchedulesStep term={term} offered={offered} student={student} selected={state.selected}
                                               preferences={state.preferences}
                                               onSelect={(selected) => selected.length ? update({selected}) : goTo("courses", {selected})}
                                               onPreferences={(preferences) => update({preferences})}
                                               onEdit={() => goTo("courses")}/>
                            )}
                        </div>
                    </>
                )}
            </div>
        </>
    );
}
