import {useState} from "react";
import styles from "../../styles/pages/schedule_maker.module.scss";
import Emoji from "./emoji.tsx";
import Icon from "./icon.tsx";
import Sheet from "./sheet.tsx";
import {COLLEGES, shortDegreeName} from "../../lib/schedule/colleges.ts";
import type {Degree} from "../../typed/degree.ts";

type MajorSheetProps = {
    degrees: Degree[];
    degree: Degree | undefined;
    onPick: (degree: Degree) => void;
    closing: boolean;
    onClose: () => void;
};

/** Asks for the college first, so there are only a few majors to look through. */
export default function MajorSheet({degrees, degree, onPick, closing, onClose}: MajorSheetProps) {
    const [college, setCollege] = useState(degree?.college);
    const chosen = COLLEGES.find((option) => option.college === college);

    const pickCollege = (next: string) => {
        const options = degrees.filter((option) => option.college === next);
        // Some colleges only have one degree, so there is nothing left to pick.
        if (options.length === 1) {
            onPick(options[0]);
        } else {
            setCollege(next);
        }
    };

    return (
        <Sheet title="What do you study?" closing={closing} onClose={onClose}>
            {chosen ? (
                <>
                    <button type="button" className={styles.chosen} onClick={() => setCollege(undefined)}>
                        <Emoji code={chosen.emoji} size={28}/>{chosen.name}<span>Change</span>
                    </button>
                    <div className={styles.options} role="group" aria-label="Major">
                        {degrees.filter((option) => option.college === college).map((option) => (
                            <button key={option.id} type="button" className={styles.option} aria-pressed={option.id === degree?.id} onClick={() => onPick(option)}>
                                <span className={styles.mark}><Icon name="check" size={14}/></span>{shortDegreeName(option.name)}
                            </button>
                        ))}
                    </div>
                </>
            ) : (
                <div className={styles.colleges}>
                    {COLLEGES.map(({college: value, name, emoji}) => (
                        <button key={value} type="button" onClick={() => pickCollege(value)}><Emoji code={emoji} size={34}/>{name}</button>
                    ))}
                </div>
            )}
        </Sheet>
    );
}
