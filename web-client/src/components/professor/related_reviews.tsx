import styles from "../../styles/components/professor/review_list.module.scss";
import {SimilarProfessors} from "../../typed/professor.ts";
import {Link} from "react-router-dom";
import {encodePathSegment} from "../../lib/metadata.ts";
import {glideFrom, type HeadingState} from "../../lib/view_transition.ts";
import {pluralize} from "../../utils.tsx";

// Sits between reviews, so it stays one short row that is easy to scroll past.
export default function RelatedReviews(props: {reviews: SimilarProfessors[]}) {

    return (
        <section className={styles.related}>
            <h2>Students also reviewed</h2>

            <div className={styles.relatedRow}>
                {props.reviews.map((value) => {
                    // A real link so search engines can follow it from one professor page to the next.
                    const state: HeadingState = {heading: value.professor_name};
                    return <Link key={value.professor_email} className={styles.relatedProfessor} viewTransition state={state}
                                 to={`/professor/${encodePathSegment(value.professor_email)}`} onClick={(event) => {
                        glideFrom(event.currentTarget.querySelector<HTMLElement>(`.${styles.relatedName}`));
                        if (typeof window !== "undefined" && (window as any).clarity) {
                            (window as any).clarity("set", "UsedRecommendation", "true");
                        }
                    }}>
                        <span className={styles.relatedName}>{value.professor_name}</span>
                        <span className={styles.relatedInfo}>
                            <svg width="14" height="14" viewBox="0 0 24 24" aria-hidden="true">
                                <path fill="currentColor"
                                      d="M12 17.27L18.18 21l-1.64-7.03L22 9.24l-7.19-.61L12 2L9.19 8.63L2 9.24l5.46 4.73L5.82 21z"/>
                            </svg>
                            <strong>{value.score.toFixed(1)}</strong>
                            {value.reviews_count > 5
                                ? `${Math.floor(value.reviews_count / 5) * 5}+ reviews`
                                : `${value.reviews_count} ${pluralize(value.reviews_count, "review")}`}
                        </span>
                    </Link>
                })}
            </div>
        </section>
    )
}
