import {useMemo} from "react";
import styles from "../../styles/components/professor/review_list.module.scss";
import {type CourseChoice, type ReviewFilter, STAR_LEVELS} from "../../lib/review_filters.ts";
import {pluralize} from "../../utils.tsx";
import Dropdown from "../dropdown.tsx";

export default function ReviewFilters(props: {
    filter: ReviewFilter,
    onChange: (filter: ReviewFilter) => void,
    courses: CourseChoice[],
    starCounts: Map<number, number>
}) {
    const {filter, onChange, courses} = props;
    const courseOptions = useMemo(() => [
        {value: "", name: "All courses"},
        ...courses.map((course) => ({value: course.tag, name: course.name, count: course.count}))
    ], [courses]);

    const stars = STAR_LEVELS.map((level) => {
        const isChosen = filter.stars === level;

        return (
            <button key={level} type="button" className={`${styles.chip} ${isChosen ? styles.chosen : ""}`}
                    aria-pressed={isChosen} aria-label={`${level} ${pluralize(level, "star")}`}
                    disabled={!props.starCounts.get(level)}
                    onClick={() => onChange({...filter, stars: isChosen ? null : level})}>
                {level}
                <svg width="14" height="14" viewBox="0 0 24 24" aria-hidden="true">
                    <path fill="currentColor"
                          d="M12 17.27L18.18 21l-1.64-7.03L22 9.24l-7.19-.61L12 2L9.19 8.63L2 9.24l5.46 4.73L5.82 21z"/>
                </svg>
            </button>
        );
    });

    if (courses.length <= 1) {
        return <div className={styles.filters} role="group" aria-label="Filter reviews">
            <div className={styles.chips}>{stars}</div>
        </div>;
    }

    return (
        // The button shows the course code, which always fits. A full name would push the stars aside.
        <Dropdown label="Course" options={courseOptions} value={filter.course} buttonText={filter.course || "All courses"}
                  buttonClassName={`${styles.chip} ${styles.coursePicker} ${filter.course ? styles.chosen : ""}`}
                  onChange={(course) => onChange({...filter, course})}>
            {(button, list) => (
                <div className={styles.filters} role="group" aria-label="Filter reviews">
                    <div className={styles.chips}>{button}{stars}</div>
                    {list}
                </div>
            )}
        </Dropdown>
    );
}
