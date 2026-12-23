import type {CSSProperties} from "react";
import styles from "../../styles/components/schedule/step_nav.module.scss";
import Icon from "./icon.tsx";
import type {PlannerStep} from "../../lib/schedule/storage.ts";

type StepNavProps = {
    steps: {step: PlannerStep; name: string}[];
    current: PlannerStep;
    /** Whether a later step already has something in it. */
    isReady: (step: PlannerStep) => boolean;
    onStep: (step: PlannerStep) => void;
};

/** Where the student is, and the way back to what they answered. */
export default function StepNav({steps, current, isReady, onStep}: StepNavProps) {
    const index = steps.findIndex(({step}) => step === current);
    return (
        <nav className={styles.steps} aria-label="Steps" style={{"--index": index, "--count": steps.length} as CSSProperties}>
            <ol>
                {steps.map(({step, name}, i) => (
                    <li key={step}>
                        <button type="button" aria-current={i === index ? "step" : undefined} disabled={i > index && !isReady(step)}
                                onClick={() => i !== index && onStep(step)}>
                            {i < index && <Icon name="check" size={14}/>}{name}
                        </button>
                    </li>
                ))}
            </ol>
        </nav>
    );
}
