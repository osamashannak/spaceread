import styles from "../../styles/components/professor/review_form.module.scss";
import ReviewStarInput from "./review_star_input.tsx";

// Holds the review form's place while its code loads, so nothing below it moves.
export default function DisabledReviewForm() {
    return (
        <section className={`${styles.reviewForm} ${styles.starReviewForm} ${styles.starReviewFormClosed}`} aria-busy="true">
            <ReviewStarInput value={undefined} onChange={() => undefined} disabled/>
        </section>
    );
}
