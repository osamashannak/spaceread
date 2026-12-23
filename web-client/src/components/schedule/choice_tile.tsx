import {useState, type ReactNode} from "react";
import styles from "../../styles/pages/schedule_maker.module.scss";
import colors from "../../styles/components/schedule/colors.module.scss";
import Sheet from "./sheet.tsx";
import {listNames, plural} from "../../lib/schedule/format.ts";
import type {OfferedCourse} from "../../lib/schedule/needs.ts";

// As long as the way out in sheet.module.scss.
const CLOSE_TIME = 200;

type ChoiceTileProps = {
    /** Courses where one is enough. */
    courses: OfferedCourse[];
    colorOf: Record<string, number>;
    /** Shows one of the courses. It calls back once the student decides. */
    tile: (course: OfferedCourse, onDone: () => void) => ReactNode;
};

/** One tile for courses that count for the same thing, which opens them to choose from. */
export default function ChoiceTile({courses, colorOf, tile}: ChoiceTileProps) {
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
            <button type="button" className={`${styles.courseTile} ${styles.choiceTile} ${colors.course}`} data-color={chosen && colorOf[chosen.tag]}
                    aria-pressed={Boolean(chosen)} aria-haspopup="dialog" onClick={() => setOpen(true)}>
                <strong>{chosen?.title ?? area ?? listNames(courses.map(({title}) => title), "or")}</strong>
                <small>{!chosen ? "Choose one" : [chosen.tag, chosen.creditHours !== 3 && plural(chosen.creditHours, "credit")].filter(Boolean).join(" · ")}</small>
                <span className={styles.toggleIcon} aria-hidden="true">{chosen ? "✓" : "›"}</span>
            </button>
            {open && (
                <Sheet title={area ?? "Choose one"} subtitle={area && "Choose one"} closing={closing} onClose={close}>
                    <ul className={styles.tiles}>{courses.map((course) => tile(course, close))}</ul>
                </Sheet>
            )}
        </li>
    );
}
