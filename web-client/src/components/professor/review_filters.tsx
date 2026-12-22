import styles from "../../styles/components/professor/review_list.module.scss";
import {type CourseChoice, type ReviewFilter, STAR_LEVELS} from "../../lib/review_filters.ts";
import PickerArrow from "./picker_arrow.tsx";
import {pluralize} from "../../utils.tsx";

export default function ReviewFilters(props: {
    filter: ReviewFilter,
    onChange: (filter: ReviewFilter) => void,
    courses: CourseChoice[],
    starCounts: Map<number, number>
}) {
    const {filter, onChange, courses} = props;

    return (
        <div className={styles.chips} role="group" aria-label="Filter reviews">
            {courses.length > 1 && (
                <div className={`${styles.chip} ${styles.picker} ${filter.course ? styles.chosen : ""}`}>
                    <select aria-label="Course" value={filter.course}
                            onChange={(event) => onChange({...filter, course: event.target.value})}>
                        <option value="">All courses</option>
                        {courses.map((course) => (
                            <option key={course.tag} value={course.tag}>{course.name} ({course.count})</option>
                        ))}
                    </select>
                    <PickerArrow/>
                </div>
            )}

            {STAR_LEVELS.map((stars) => {
                const isChosen = filter.stars === stars;

                return (
                    <button key={stars} type="button" className={`${styles.chip} ${isChosen ? styles.chosen : ""}`}
                            aria-pressed={isChosen} aria-label={`${stars} ${pluralize(stars, "star")}`}
                            disabled={!props.starCounts.get(stars)}
                            onClick={() => onChange({...filter, stars: isChosen ? null : stars})}>
                        {stars}
                        <svg width="14" height="14" viewBox="0 0 24 24" aria-hidden="true">
                            <path fill="currentColor"
                                  d="M12 17.27L18.18 21l-1.64-7.03L22 9.24l-7.19-.61L12 2L9.19 8.63L2 9.24l5.46 4.73L5.82 21z"/>
                        </svg>
                    </button>
                );
            })}
        </div>
    );
}
