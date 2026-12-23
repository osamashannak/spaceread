import styles from "../../styles/pages/schedule_maker.module.scss";
import colors from "../../styles/components/schedule/colors.module.scss";
import Icon from "./icon.tsx";
import {listNames, plural} from "../../lib/schedule/format.ts";
import type {OfferedCourse} from "../../lib/schedule/needs.ts";

type CourseRowProps = {
    course: OfferedCourse;
    color: number | undefined;
    /** What still has to be picked to go with it. */
    partners: string[];
    /** Courses in the week that it takes the place of, because only one of them counts. */
    replaces: string[];
    /** Whether it's a search result, away from the courses that count instead. */
    found?: boolean;
    /** Whether it's the only course for its area, which is then named after what it's for. */
    area?: boolean;
    onToggle: () => void;
};

export default function CourseRow({course, color, partners, replaces, found, area, onToggle}: CourseRowProps) {
    const {tag, title, creditHours, list, open, restriction, years, missing, either} = course;
    const selected = color !== undefined;
    const notes = [
        restriction === "year" ? `Usually for ${years}` : restriction === "college" ? "Usually for another college" : null,
        missing.length ? `Needs ${missing.slice(0, 2).map((options) => listNames(options.slice(0, 3), "or")).join(missing.some((options) => options.length > 1) ? ", and " : " and ")} first` : null,
        found && replaces.length ? `Replaces ${listNames(replaces)}` : found && either.length && either.length <= 2 ? `Choose ${listNames(["this", ...either], "or")}` : null,
        partners.length ? `Take it with ${listNames(partners)}` : null,
        !open ? "Full" : null,
    ].filter((note) => note !== null);

    return (
        <li>
            <button type="button" className={`${styles.courseRow} ${colors.course}`} data-color={color} aria-pressed={selected} onClick={onToggle}>
                <span>
                    <strong>{area ? list : title}</strong>
                    {/* Nearly every course is 3 credits, so only the others say it. */}
                    <small>{[area && title, tag, creditHours !== 3 && plural(creditHours, "credit"), !area && list].filter(Boolean).join(" · ")}</small>
                    {notes.map((note) => <small key={note} className={styles.tag}>{note}</small>)}
                </span>
                <span className={styles.toggleIcon}><Icon name={selected ? "check" : "plus"}/></span>
            </button>
        </li>
    );
}
