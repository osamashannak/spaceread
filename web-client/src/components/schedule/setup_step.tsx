import styles from "../../styles/pages/schedule_maker.module.scss";
import type {PlannerState} from "../../lib/schedule/storage.ts";
import type {Degree} from "../../typed/degree.ts";

const COLLEGE_NAMES: Record<string, string> = {
    agriculture: "Agriculture and Veterinary Medicine",
    business: "Business and Economics",
    computing: "Computing and Information Technology",
    education: "Education",
    engineering: "Engineering",
    humanities: "Humanities and Social Sciences",
    law: "Law",
    medicine: "Medicine and Health Sciences",
    science: "Science",
};

const STUDENTS = [{campus: "female", label: "Female student"}, {campus: "male", label: "Male student"}] as const;

type SetupStepProps = {
    term: string;
    degrees: Degree[];
    state: PlannerState;
    onChange: (changes: Partial<PlannerState>) => void;
    onNext: () => void;
    onSkip: () => void;
};

export default function SetupStep({term, degrees, state, onChange, onNext, onSkip}: SetupStepProps) {
    const colleges = Object.entries(COLLEGE_NAMES)
        .map(([college, name]) => ({name, degrees: degrees.filter((degree) => degree.college === college)}))
        .filter((group) => group.degrees.length);

    return (
        <section className={styles.panel}>
            <h2 className={styles.heading}>Plan your {term} schedule</h2>
            <fieldset className={styles.fieldset}>
                <legend className={styles.label}>I'm a</legend>
                <div className={styles.segments}>
                    {STUDENTS.map(({campus, label}) => (
                        <button key={campus} type="button" className={styles.segment} aria-pressed={state.campus === campus}
                                onClick={() => onChange({campus})}>{label}</button>
                    ))}
                </div>
            </fieldset>

            <label className={styles.label} htmlFor="planner-degree">Your major</label>
            <select id="planner-degree" className={styles.select} value={state.degree ?? ""}
                    onChange={(event) => onChange({degree: event.target.value || null})}>
                <option value="">Choose your major</option>
                {colleges.map((college) => (
                    <optgroup key={college.name} label={college.name}>
                        {college.degrees.map(({id, name}) => <option key={id} value={id}>{shortDegreeName(name)}</option>)}
                    </optgroup>
                ))}
            </select>

            <button type="button" className={styles.primaryButton} disabled={!state.campus || !state.degree} onClick={onNext}>Continue</button>
            <button type="button" className={styles.skipButton} disabled={!state.campus} onClick={onSkip}>I already know my courses</button>
        </section>
    );
}

/** "Bachelor of Science in Physics" becomes "Physics", which is easier to scan in a list. */
function shortDegreeName(name: string) {
    return name
        .replace(/^Bachelor of (?:Business Administration|Science|Arts|Education) in (?:the )?/, "")
        .replace(/^Bachelor of /, "")
        .replace(/^Doctor of /, "");
}
