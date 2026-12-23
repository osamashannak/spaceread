import {useState} from "react";
import styles from "../../styles/pages/schedule_maker.module.scss";
import Emoji from "./emoji.tsx";
import Icon from "./icon.tsx";
import type {PlannerState} from "../../lib/schedule/storage.ts";
import type {Degree} from "../../typed/degree.ts";

const STUDENTS = [
    {campus: "female", label: "Female student", emoji: "1f469-200d-1f393"},
    {campus: "male", label: "Male student", emoji: "1f468-200d-1f393"},
] as const;

const COLLEGES = [
    {college: "business", name: "Business", emoji: "1f4bc"},
    {college: "computing", name: "IT", emoji: "1f4bb"},
    {college: "engineering", name: "Engineering", emoji: "2699"},
    {college: "science", name: "Science", emoji: "1f52c"},
    {college: "medicine", name: "Health", emoji: "1fa7a"},
    {college: "law", name: "Law", emoji: "2696"},
    {college: "humanities", name: "Humanities", emoji: "1f4da"},
    {college: "education", name: "Education", emoji: "1f34e"},
    {college: "agriculture", name: "Agriculture", emoji: "1f331"},
];

type SetupStepProps = {
    term: string;
    degrees: Degree[];
    state: PlannerState;
    onChange: (changes: Partial<PlannerState>) => void;
    onNext: () => void;
};

export default function SetupStep({term, degrees, state, onChange, onNext}: SetupStepProps) {
    const [college, setCollege] = useState(() => degrees.find(({id}) => id === state.degree)?.college);
    const chosen = COLLEGES.find((option) => option.college === college);
    const majors = degrees.filter((degree) => degree.college === college);

    const pickCollege = (next: string | undefined) => {
        setCollege(next);
        const options = degrees.filter((degree) => degree.college === next);
        // Some colleges only have one degree, so there is nothing left to pick.
        onChange({degree: options.length === 1 ? options[0].id : null});
    };

    return (
        <section className={styles.panel}>
            <div className={styles.lead}>
                <h2 className={styles.heading}>Let's build your {term}</h2>
                <div className={styles.pair} role="group" aria-label="I'm a">
                    {STUDENTS.map(({campus, label, emoji}) => (
                        <button key={campus} type="button" className={styles.studentTile} aria-pressed={state.campus === campus}
                                onClick={() => state.campus !== campus && onChange({campus})}>
                            <Emoji code={emoji} size={52}/>{label}
                        </button>
                    ))}
                </div>
            </div>

            <div className={`${styles.body} ${styles.card}`} data-next={!state.campus}>
                <h3 className={styles.question}>What do you study?</h3>
                {chosen ? (
                    <>
                        <button type="button" className={styles.chosen} onClick={() => pickCollege(undefined)}>
                            <Emoji code={chosen.emoji} size={28}/>{chosen.name}<span>Change</span>
                        </button>
                        <div className={styles.options} role="group" aria-label="Major">
                            {majors.map(({id, name}) => (
                                <button key={id} type="button" className={styles.option} aria-pressed={state.degree === id}
                                        onClick={() => state.degree !== id && onChange({degree: id})}>
                                    <span className={styles.mark}><Icon name="check" size={14}/></span>{shortDegreeName(name)}
                                </button>
                            ))}
                        </div>
                    </>
                ) : (
                    <div className={styles.colleges}>
                        {COLLEGES.map(({college: value, name, emoji}) => (
                            <button key={value} type="button" onClick={() => pickCollege(value)}>
                                <Emoji code={emoji} size={34}/>{name}
                            </button>
                        ))}
                    </div>
                )}
            </div>

            <div className={styles.tray}>
                <button type="button" className={styles.primaryButton} disabled={!state.campus || !state.degree} onClick={onNext}>Let's go</button>
            </div>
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
