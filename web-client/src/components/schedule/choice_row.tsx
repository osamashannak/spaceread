import {useState, type ReactNode} from "react";
import styles from "../../styles/pages/schedule_maker.module.scss";
import colors from "../../styles/components/schedule/colors.module.scss";
import Collapse from "./collapse.tsx";
import Icon from "./icon.tsx";
import type {Entry} from "../../lib/schedule/entries.ts";
import {listNames, plural} from "../../lib/schedule/format.ts";
import type {OfferedCourse} from "../../lib/schedule/needs.ts";

type ChoiceRowProps = {
    choice: Entry;
    colorOf: Record<string, number>;
    /** Shows one of the courses. It calls back once the student decides. */
    row: (course: OfferedCourse, onDone: () => void) => ReactNode;
};

/** One row for courses that count for the same thing, which opens to choose from them. It keeps its name, like in Degree Works. */
export default function ChoiceRow({choice: {title, label, several, courses}, colorOf, row}: ChoiceRowProps) {
    const [open, setOpen] = useState(false);
    const picked = courses.filter(({tag}) => tag in colorOf);
    const chosen = several ? undefined : picked[0];

    return (
        <li>
            <button type="button" className={`${styles.courseRow} ${colors.course}`} data-color={chosen && colorOf[chosen.tag]}
                    aria-pressed={Boolean(chosen)} aria-expanded={open} onClick={() => setOpen(!open)}>
                <span>
                    <strong>{title ?? listNames(courses.map(({title}) => title), "or")}</strong>
                    {picked.length > 0 && <small>{chosen ? chosen.title : listNames(picked.map(({tag}) => tag))}</small>}
                </span>
                <small className={styles.code}>{chosen ? chosen.tag : label}{chosen && chosen.creditHours !== 3 && <span>{plural(chosen.creditHours, "credit")}</span>}</small>
                <span className={styles.toggleIcon}><Icon name={chosen && !open ? "check" : "down"}/></span>
            </button>
            <Collapse open={open}><ul className={styles.choices}>{courses.map((course) => row(course, () => !several && setOpen(false)))}</ul></Collapse>
        </li>
    );
}
