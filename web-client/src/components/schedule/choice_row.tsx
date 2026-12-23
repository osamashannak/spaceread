import {useState, type ReactNode} from "react";
import styles from "../../styles/pages/schedule_maker.module.scss";
import colors from "../../styles/components/schedule/colors.module.scss";
import Icon from "./icon.tsx";
import Sheet from "./sheet.tsx";
import {listNames, plural} from "../../lib/schedule/format.ts";
import type {OfferedCourse} from "../../lib/schedule/needs.ts";

// As long as the way out in sheet.module.scss.
const CLOSE_TIME = 200;

type ChoiceRowProps = {
    /** Courses where one is enough. */
    courses: OfferedCourse[];
    colorOf: Record<string, number>;
    /** Shows one of the courses. It calls back once the student decides. */
    row: (course: OfferedCourse, onDone: () => void) => ReactNode;
};

/** One row for courses that count for the same thing, which opens them to choose from. */
export default function ChoiceRow({courses, colorOf, row}: ChoiceRowProps) {
    const [open, setOpen] = useState(false);
    const [closing, setClosing] = useState(false);
    const chosen = courses.find(({tag}) => tag in colorOf);
    const area = courses[0].list;

    const close = () => {
        if (!closing) {
            setClosing(true);
            setTimeout(() => {
                setOpen(false);
                setClosing(false);
            }, CLOSE_TIME);
        }
    };

    return (
        <li>
            <button type="button" className={`${styles.courseRow} ${colors.course}`} data-color={chosen && colorOf[chosen.tag]}
                    aria-pressed={Boolean(chosen)} aria-haspopup="dialog" onClick={() => setOpen(true)}>
                <span>
                    <strong>{chosen?.title ?? area ?? listNames(courses.map(({title}) => title), "or")}</strong>
                    <small>{!chosen ? "Choose one" : [chosen.tag, chosen.creditHours !== 3 && plural(chosen.creditHours, "credit")].filter(Boolean).join(" · ")}</small>
                </span>
                <span className={styles.toggleIcon}><Icon name={chosen ? "check" : "chevron"}/></span>
            </button>
            {open && (
                <Sheet title={area ?? "Choose one"} subtitle={area && "Choose one"} closing={closing} onClose={close}>
                    <ul className={styles.courses}>{courses.map((course) => row(course, close))}</ul>
                </Sheet>
            )}
        </li>
    );
}
