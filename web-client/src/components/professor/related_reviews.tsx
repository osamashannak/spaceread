import styles from "../../styles/components/professor/review_list.module.scss";
import {SimilarProfessors} from "../../typed/professor.ts";
import {Link} from "react-router-dom";
import {encodePathSegment} from "../../lib/metadata.ts";
import {glideFrom, type HeadingState} from "../../lib/view_transition.ts";
import {pluralize} from "../../utils.tsx";

export default function RelatedReviews(props: {reviews: SimilarProfessors[]}) {

    return (
        <section className={styles.related}>
            <h2>Students also reviewed</h2>
            <p>Other professors rated by the same students</p>

            {props.reviews.map((value, index) => {
                // A real link so search engines can follow it from one professor page to the next.
                const state: HeadingState = {heading: value.professor_name};
                return <Link key={index} className={styles.relatedProfessor} viewTransition state={state}
                             to={`/professor/${encodePathSegment(value.professor_email)}`} onClick={(event) => {
                    glideFrom(event.currentTarget.querySelector<HTMLElement>(`.${styles.relatedName}`));
                    if (typeof window !== "undefined" && (window as any).clarity) {
                        (window as any).clarity("set", "UsedRecommendation", "true");
                    }
                }}>
                    <div className={styles.relatedScore}>{value.score.toFixed(1)}</div>
                    <div>
                        <span className={styles.relatedName}>{value.professor_name}</span>
                        <p dir={"auto"} className={styles.relatedPreview}>{value.review_preview.slice(0, 100).trim()}…</p>
                        <p className={styles.relatedInfo}>
                            {value.reviews_count > 5
                                ? `${Math.floor(value.reviews_count / 5) * 5}+ reviews`
                                : `${value.reviews_count} ${pluralize(value.reviews_count, "review")}`}
                            {" · "}{value.professor_college}
                        </p>
                    </div>
                </Link>
            })}
        </section>
    )
}
