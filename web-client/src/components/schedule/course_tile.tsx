import styles from "../../styles/pages/schedule_maker.module.scss";
import colors from "../../styles/components/schedule/colors.module.scss";
import {listNames, plural} from "../../lib/schedule/format.ts";
import type {OfferedCourse} from "../../lib/schedule/needs.ts";

type CourseTileProps = {
    course: OfferedCourse;
    color: number | undefined;
    /** What still has to be picked to go with it. */
    partners: string[];
    /** Whether to say which courses count instead, when they aren't next to it. */
    showEither?: boolean;
    onToggle: () => void;
};

export default function CourseTile({course, color, partners, showEither, onToggle}: CourseTileProps) {
    const {tag, title, creditHours, list, open, restriction, years, missing, either} = course;
    const selected = color !== undefined;
    const notes = [
        restriction === "year" ? `Usually for ${years}` : restriction === "college" ? "Usually for another college" : null,
        missing.length ? `Needs ${missing.slice(0, 2).map((options) => listNames(options.slice(0, 3), "or")).join(missing.some((options) => options.length > 1) ? ", and " : " and ")} first` : null,
        showEither && either.length && either.length <= 2 ? `Choose ${listNames(["this", ...either], "or")}` : null,
        partners.length ? `Take it with ${listNames(partners)}` : null,
        !open ? "Full" : null,
    ].filter((note) => note !== null);

    return (
        <li>
            <button type="button" className={`${styles.courseTile} ${colors.course}`} data-color={color} aria-pressed={selected} onClick={onToggle}>
                <strong>{title}</strong>
                {/* Nearly every course is 3 credits, so only the others say it. */}
                <small>{[tag, creditHours !== 3 && plural(creditHours, "credit"), list].filter(Boolean).join(" · ")}</small>
                {notes.map((note) => <small key={note} className={styles.tag}>{note}</small>)}
                <span className={styles.toggleIcon} aria-hidden="true">{selected ? "✓" : "+"}</span>
            </button>
        </li>
    );
}
