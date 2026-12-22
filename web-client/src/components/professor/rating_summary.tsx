import styles from "../../styles/components/professor/rating_summary.module.scss";
import {countByStars, STAR_LEVELS} from "../../lib/review_filters.ts";
import type {ReviewAPI} from "../../typed/professor.ts";
import {pluralize} from "../../utils.tsx";

// The bars grow in, unless the summary was already on the screen before a refresh (`still`).
export default function RatingSummary(props: { score: number, reviews: ReviewAPI[], still?: boolean }) {
    const total = props.reviews.length;
    const counts = countByStars(props.reviews);
    const recommend = Math.round((props.reviews.filter((review) => review.positive).length / total) * 100);
    const spread = STAR_LEVELS
        .map((stars) => `${stars} ${pluralize(stars, "star")}: ${counts.get(stars)}`)
        .join(", ");

    return (
        <div className={styles.summary}>
            <div>
                <div className={styles.score} role="img" aria-label={`${props.score} out of 5 overall rating`}>
                    {props.score.toFixed(1)}
                </div>
                <p className={styles.recommend}>{recommend}% recommend</p>
            </div>

            <div className={`${styles.chart} ${props.still ? styles.still : ""}`} role="img" aria-label={spread}>
                {STAR_LEVELS.map((stars) => (
                    <div key={stars} className={styles.row}>
                        <span>{stars}</span>
                        <span className={styles.track}>
                            {counts.get(stars)! > 0 && (
                                <span className={styles.bar} style={{width: `max(6px, ${(counts.get(stars)! / total) * 100}%)`}}/>
                            )}
                        </span>
                    </div>
                ))}
            </div>
        </div>
    );
}
