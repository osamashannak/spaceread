import styles from "../../styles/pages/schedule_maker.module.scss";
import Icon from "./icon.tsx";
import Sheet from "./sheet.tsx";

type OptionSheetProps<T> = {
    title: string;
    options: {value: T; label: string}[];
    picked: T | null;
    onPick: (value: T) => void;
    closing: boolean;
    onClose: () => void;
};

/** A question with one answer. */
export default function OptionSheet<T extends string | number>({title, options, picked, onPick, closing, onClose}: OptionSheetProps<T>) {
    return (
        <Sheet title={title} closing={closing} onClose={onClose}>
            <div className={styles.options} role="group" aria-label={title}>
                {options.map(({value, label}) => (
                    <button key={value} type="button" className={styles.option} aria-pressed={value === picked} onClick={() => value === picked ? onClose() : onPick(value)}>
                        <span className={styles.mark}><Icon name="check" size={14}/></span>{label}
                    </button>
                ))}
            </div>
        </Sheet>
    );
}
