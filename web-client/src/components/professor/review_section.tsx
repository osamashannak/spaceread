import {useEffect, useRef, useState} from "react";
import {ReviewAPI, SimilarProfessors} from "../../typed/professor.ts";
import styles from "../../styles/pages/professor.module.scss";
import {pluralize} from "../../utils.tsx";
import Review from "./review.tsx";
import reviewStyles from "../../styles/components/professor/review.module.scss";
import SortReviews from "./sort_reviews.tsx";
import RelatedReviews from "./related_reviews.tsx";

// Rendering hundreds of reviews at once makes every later tap slow on phones, so
// reviews render 20 at a time and the next batch loads as the reader nears the end.
const REVIEWS_PAGE_SIZE = 20;
// Start loading the next batch this far before the end of the list comes into view.
const AUTO_LOAD_MARGIN = "800px 0px";

export default function ReviewSection(props: { professorReviews: ReviewAPI[], focusedReviewId?: string; relatedReviews?: SimilarProfessors[] }) {

    const reviews = props.professorReviews;
    const reviewCount = reviews.length;
    const relatedReviews = props.relatedReviews || [];

    const [visibleCount, setVisibleCount] = useState(REVIEWS_PAGE_SIZE);
    // A review linked by #id must be rendered even when it is past the first page.
    const focusedIndex = props.focusedReviewId
        ? reviews.findIndex((review) => review.id === props.focusedReviewId)
        : -1;
    const shownCount = Math.max(visibleCount, focusedIndex + 1);
    const shownReviews = reviews.slice(0, shownCount);
    const hiddenCount = reviewCount - shownReviews.length;
    const loadMoreRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
        const marker = loadMoreRef.current;
        if (hiddenCount <= 0 || !marker) return;

        if (typeof IntersectionObserver === "undefined") {
            setVisibleCount(reviewCount);
            return;
        }

        // Re-created after each batch, so a marker still in range loads the next one too.
        const observer = new IntersectionObserver((entries) => {
            if (entries.some((entry) => entry.isIntersecting)) {
                setVisibleCount(shownCount + REVIEWS_PAGE_SIZE);
            }
        }, {rootMargin: AUTO_LOAD_MARGIN});

        observer.observe(marker);
        return () => observer.disconnect();
    }, [hiddenCount, shownCount, reviewCount]);

    return (
        <div className={styles.commentsSection}>
            {reviewCount > 0 && <div className={styles.sortButtonWrapper}>
                <div className={styles.commentsCount}>
                    <span>{reviewCount} {pluralize(reviewCount, "review")}</span>
                </div>
                {reviewCount > 1 && <div>
                    <SortReviews/>
                </div>}
            </div>}


            <div className={reviewStyles.commentsList}>

                {
                    reviewCount > 0 ?
                        <>
                            {shownReviews.map((value) => (
                                <Review key={value.id} {...value} autoOpenReplies={props.focusedReviewId === value.id}/>
                            ))}
                            {hiddenCount > 0 && (
                                <div ref={loadMoreRef} className={reviewStyles.loadMoreReviews} aria-hidden="true"/>
                            )}
                        </>
                        : (
                            // Older reviews may exist but aren't sent to the page, so this can't say "no reviews yet".
                            <div className={reviewStyles.noReviews}>
                                <h2>No recent reviews</h2>
                                <p>Taken a class with this professor? Choose a star rating above to share your experience.</p>
                            </div>
                        )
                }

                {/* Always in the page, even before every review has loaded, so search engines can follow the links. */}
                {relatedReviews.length > 0 && <RelatedReviews reviews={relatedReviews}/>}

            </div>
        </div>
    )
}
