import {Link} from "react-router-dom";
import styles from "../../styles/pages/search_page.module.scss";
import {similarCourses} from "../../lib/similar_courses.ts";
import type {CourseItem} from "../../typed/searchbox.ts";
import ChevronIcon from "../chevron_icon.tsx";
import RowLink from "../row_link.tsx";
import SearchBox from "../searchbox.tsx";
import SubjectCards from "../subject_cards.tsx";
import SubjectIcon from "../subject_icon.tsx";

// Long enough for any code. The address can have anything in it.
const MAX_CODE_LENGTH = 40;

/** Leads to the course that somebody was probably looking for, or to a place to look for it. */
export default function CourseNotFound({code, courses}: { code: string, courses: CourseItem[] }) {
    const similar = similarCourses(courses, code);
    const shownCode = code.length > MAX_CODE_LENGTH ? `${code.slice(0, MAX_CODE_LENGTH)}…` : code.toUpperCase();

    return (
        <div className={styles.notFound}>
            <section className={styles.panel}>
                <h1>Course not found</h1>
                <p className={styles.copy}>
                    There’s no course with the code <strong>{shownCode}</strong>. Check it for a typo, or search by name.
                </p>
                <div className={styles.search}><SearchBox type="course" placeholder="Course code or name"/></div>
            </section>
            {similar.length > 0 ? <>
                <section className={styles.suggestions}>
                    <h2>Did you mean one of these?</h2>
                    <div className={styles.items}>
                        {similar.map(({tag, name}) => (
                            <Link key={tag} className={styles.item} viewTransition to={`/course/${tag}`} state={{heading: name}}>
                                <span className={styles.code}>{tag}</span>
                                <span className={styles.text}><strong>{name}</strong></span>
                                <ChevronIcon/>
                            </Link>
                        ))}
                    </div>
                </section>
                <div className={styles.planner}>
                    <RowLink icon={<SubjectIcon name="book"/>} viewTransition to="/course">Browse all courses</RowLink>
                </div>
            </> : <SubjectCards/>}
        </div>
    );
}
