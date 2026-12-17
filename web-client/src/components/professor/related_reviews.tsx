import styles from "../../styles/pages/professor.module.scss";
import {SimilarProfessors} from "../../typed/professor.ts";
import {Link} from "react-router-dom";
import {encodePathSegment} from "../../lib/metadata.ts";

export default function RelatedReviews(props: {reviews: SimilarProfessors[]}) {

    return (
        <section className={styles.relatedProfSection}>
            <div className={styles.relatedProfAbout}>
                <h2 className={styles.largeText}>Professors for you</h2>
                <span className={styles.subText}>View professors that might be related</span>
            </div>

            {props.reviews.map((value, index) => {
                // A real link so search engines can follow it from one professor page to the next.
                return <Link key={index} className={styles.relatedProf}
                             to={`/professor/${encodePathSegment(value.professor_email)}`} onClick={() => {
                    if (typeof window !== "undefined" && (window as any).clarity) {
                        (window as any).clarity("set", "UsedRecommendation", "true");
                    }
                }}>
                    <div className={styles.relatedProfScore}>
                        <span>{value.score.toFixed(1)}</span>
                    </div>
                    <div className={styles.relatedProfBody}>
                        <div className={styles.relatedProfScore}>
                            <span className={styles.relatedProfName}>{value.professor_name}</span>
                        </div>
                        <div dir={"auto"} className={styles.relatedProfReview}>
                            <span>{value.review_preview.slice(0, 100).trim()}... </span>
                            <span className={styles.readMore}>Read more</span>
                        </div>
                        <div className={styles.relatedProfInfo}>
                            {value.reviews_count > 5 ? <span>{Math.floor(value.reviews_count / 5) * 5}+ comments</span> :
                                <span>{value.reviews_count}+ comments</span>
                            }
                            <div className={"text-separator"}>
                                <span>·</span>
                            </div>
                            <span>{value.professor_college}</span>

                        </div>
                    </div>
                </Link>
            })}

        </section>
    )

}