import Skeleton from "react-loading-skeleton";
import styles from "../../styles/components/professor/review_form.module.scss";

// Holds the rating box's place while the page loads. Grey like everything around it, so it doesn't
// look ready before it is, and exactly as tall as the real one, so nothing below it moves.
export default function DisabledReviewForm() {
    return (
        <section className={`${styles.reviewForm} ${styles.starReviewForm} ${styles.starReviewFormClosed}`} aria-hidden="true">
            <div className={styles.ratingRow}>
                <div className={styles.ratingTitle}><Skeleton width={160}/></div>
                <div className={styles.ratingSkeleton}><Skeleton width={230} height={26} borderRadius={13}/></div>
            </div>
        </section>
    );
}
