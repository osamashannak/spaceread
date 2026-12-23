import type {CSSProperties} from "react";
import styles from "../../styles/components/schedule/mini_week.module.scss";
import colors from "../../styles/components/schedule/colors.module.scss";
import type {Schedule} from "../../lib/schedule/planner.ts";

const FIRST_HOUR = 8;
const HOURS = 11;

/** The week as a thumbnail, so students see it fill up while they pick courses. */
export default function MiniWeek({schedule, colorOf}: {schedule: Schedule | undefined; colorOf: Record<string, number>}) {
    const choices = schedule?.choices ?? [];
    return (
        <span className={styles.week} aria-hidden="true">
            {choices.flatMap(({course, classes}) => classes
                .filter(({day}) => day >= 1 && day <= 5)
                .map(({day, start, end}, i) => (
                    <span key={`${course} ${i}`} className={colors.course} data-color={colorOf[course]} style={{
                        "--column": day - 1,
                        top: `${Math.max(0, start / 60 - FIRST_HOUR) / HOURS * 100}%`,
                        height: `${(end - start) / 60 / HOURS * 100}%`,
                    } as CSSProperties}/>
                )))}
        </span>
    );
}
