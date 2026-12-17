import {Fragment, useState} from "react";
import {ReviewAPI, SimilarProfessors} from "../../typed/professor.ts";
import styles from "../../styles/pages/professor.module.scss";
import {pluralize} from "../../utils.tsx";
import Review from "./review.tsx";
import reviewStyles from "../../styles/components/professor/review.module.scss";
import SortReviews from "./sort_reviews.tsx";
import RelatedReviews from "./related_reviews.tsx";

const RELATED_REVIEWS_INLINE_THRESHOLD = 6;
const RELATED_REVIEWS_INSERT_AFTER = 3;
// Rendering hundreds of reviews at once makes every later tap slow on phones.
const REVIEWS_PAGE_SIZE = 20;

export default function ReviewSection(props: { professorReviews: ReviewAPI[], focusedReviewId?: string; relatedReviews?: SimilarProfessors[] }) {

    const reviews = props.professorReviews;
    const reviewCount = reviews.length;
    const relatedReviews = props.relatedReviews || [];
    const showRelatedReviews = relatedReviews.length > 0;
    const showRelatedReviewsInline = showRelatedReviews && reviewCount >= RELATED_REVIEWS_INLINE_THRESHOLD;

    const [visibleCount, setVisibleCount] = useState(REVIEWS_PAGE_SIZE);
    // A review linked by #id must be rendered even when it is past the first page.
    const focusedIndex = props.focusedReviewId
        ? reviews.findIndex((review) => review.id === props.focusedReviewId)
        : -1;
    const shownCount = Math.max(visibleCount, focusedIndex + 1);
    const shownReviews = reviews.slice(0, shownCount);
    const hiddenCount = reviewCount - shownReviews.length;


    return (
        <div className={styles.commentsSection}>
            <div className={styles.sortButtonWrapper}>
                <div className={styles.commentsCount}>
                    <span>{reviewCount} {pluralize(reviewCount, "Comment")}</span>
                </div>
                <div>
                    <SortReviews/>
                </div>
            </div>


            <div className={reviewStyles.commentsList}>

                {
                    reviewCount > 0 ?
                        <>
                            {shownReviews.map((value, index) => (
                                <Fragment key={value.id}>
                                    <Review {...value} autoOpenReplies={props.focusedReviewId === value.id}/>
                                    {showRelatedReviewsInline && index === RELATED_REVIEWS_INSERT_AFTER - 1 && (
                                        <RelatedReviews reviews={relatedReviews}/>
                                    )}
                                </Fragment>
                            ))}
                            {hiddenCount > 0 && (
                                <button
                                    type="button"
                                    className={reviewStyles.showMoreReviews}
                                    onClick={() => setVisibleCount(shownCount + REVIEWS_PAGE_SIZE)}
                                >
                                    Show more reviews ({hiddenCount})
                                </button>
                            )}
                            {showRelatedReviews && !showRelatedReviewsInline && <RelatedReviews reviews={relatedReviews}/>}
                        </>
                        : (
                            <>
                                <div className={reviewStyles.noComments}><span>There are no comments.</span></div>
                                {showRelatedReviews && <RelatedReviews reviews={relatedReviews}/>}
                            </>
                        )
                }


            </div>
        </div>
    )
}
