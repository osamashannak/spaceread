import {startTransition, useEffect, useLayoutEffect, useMemo, useRef, useState} from "react";
import {ReviewAPI, SimilarProfessors} from "../../typed/professor.ts";
import styles from "../../styles/components/professor/review_list.module.scss";
import {pluralize} from "../../utils.tsx";
import Review from "./review.tsx";
import ReviewFilters from "./review_filters.tsx";
import SortReviews from "./sort_reviews.tsx";
import RelatedReviews from "./related_reviews.tsx";
import ReviewSkeleton from "../skeletons/review.tsx";
import {useListRefresh} from "../../lib/list_refresh.ts";
import {useAppDispatch, useAppSelector} from "../../redux/hooks.ts";
import {setFilter} from "../../redux/slice/professor_slice.ts";
import {averageScore, countByStars, courseChoices, filterReviews, NO_FILTER, type ReviewFilter} from "../../lib/review_filters.ts";

// Rendering hundreds of reviews at once makes every later tap slow on phones, so
// they render in small batches, each one well before the reader gets there.
const FIRST_REVIEWS = 20;
const MORE_REVIEWS = 10;
const AUTO_LOAD_MARGIN = "1600px 0px";
// Shown after the last review while there are more, for a reader who is faster than that.
const PLACEHOLDERS = 3;
const FADE_MS = 300;
// With only a handful of reviews, reading them is quicker than filtering them.
const MIN_REVIEWS_FOR_FILTERS = 5;
// Far enough down that the reader has seen some reviews, close enough that they still find it.
const REVIEWS_BEFORE_RELATED = 3;

export default function ReviewSection(props: {
    professorReviews: ReviewAPI[],
    focusedReviewId?: string;
    relatedReviews?: SimilarProfessors[],
    // Enough reviews to reach the place the reader had scrolled to before a refresh.
    minVisible?: number,
    // Comments in the order they came, with nothing to sort or filter by.
    memorial?: boolean
}) {

    const {professorReviews, memorial} = props;
    const totalCount = professorReviews.length;
    const relatedReviews = props.relatedReviews || [];

    const dispatch = useAppDispatch();
    const filter = useAppSelector((state) => state.professor.filter);
    const courses = useMemo(() => courseChoices(professorReviews), [professorReviews]);
    const starCounts = useMemo(() => countByStars(professorReviews), [professorReviews]);
    const reviews = useMemo(() => {
        const matching = filterReviews(professorReviews, filter);
        // The pinned review comes first, whichever way the others are sorted.
        return [...matching.filter((review) => review.pinned), ...matching.filter((review) => !review.pinned)];
    }, [professorReviews, filter]);
    const reviewCount = reviews.length;
    const isFiltered = filter.stars !== null || filter.course !== "";
    const postedReviewId = professorReviews.find((review) => review.fadeIn)?.id;

    const [visibleCount, setVisibleCount] = useState(Math.max(FIRST_REVIEWS, props.minVisible ?? 0));
    // A review linked by #id must be rendered even when it is past the first page.
    const focusedIndex = props.focusedReviewId
        ? reviews.findIndex((review) => review.id === props.focusedReviewId)
        : -1;
    const shownCount = Math.max(visibleCount, focusedIndex + 1);
    const shownReviews = reviews.slice(0, shownCount);
    const hiddenCount = reviewCount - shownReviews.length;
    const loadMoreRef = useRef<HTMLDivElement>(null);
    // How many reviews there were before the latest batch, until that batch is in the page.
    const loadedFrom = useRef<number | null>(null);
    const {listRef, refresh} = useListRefresh();

    function changeFilter(next: ReviewFilter) {
        refresh();
        dispatch(setFilter(next));
        setVisibleCount(FIRST_REVIEWS);
    }

    // A review just posted must never be hidden by a filter.
    useEffect(() => {
        if (postedReviewId) dispatch(setFilter(NO_FILTER));
    }, [dispatch, postedReviewId]);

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
                loadedFrom.current = shownCount;
                // Can be interrupted, so scrolling stays smooth meanwhile.
                startTransition(() => setVisibleCount(shownCount + MORE_REVIEWS));
            }
        }, {rootMargin: AUTO_LOAD_MARGIN});

        observer.observe(marker);
        return () => observer.disconnect();
    }, [hiddenCount, shownCount, reviewCount]);

    // Reviews that take the place of placeholders on the screen fade in. Further down nobody would see it.
    useLayoutEffect(() => {
        const from = loadedFrom.current;
        loadedFrom.current = null;
        if (from === null || from >= shownCount) return;

        for (const {id} of reviews.slice(from, shownCount)) {
            const item = document.getElementById(`review-${id}`);
            if (!item || item.getBoundingClientRect().top > window.innerHeight) break;
            item.animate?.([{opacity: 0}, {opacity: 1}], {duration: FADE_MS, easing: "ease-out"});
        }
    }, [reviews, shownCount]);

    const list = shownReviews.map((value) => (
        <Review key={value.id} {...value} autoOpenReplies={props.focusedReviewId === value.id} memorial={memorial}/>
    ));

    // Always in the page, even with no reviews at all, so search engines can follow the links.
    if (relatedReviews.length > 0) {
        list.splice(REVIEWS_BEFORE_RELATED, 0, <RelatedReviews key="related" reviews={relatedReviews}/>);
    }

    return (
        <div className={`${styles.list} ${isFiltered ? styles.filtered : ""}`}>
            {totalCount > 0 && <div className={styles.heading}>
                <h2>
                    <span role="status">
                        {isFiltered && `${reviewCount} of `}{totalCount} {pluralize(totalCount, memorial ? "comment" : "review")}
                        {filter.course && filter.stars === null && (
                            <span className={styles.average}>
                                <span className={styles.srOnly}>, </span>
                                <svg width="14" height="14" viewBox="0 0 24 24" aria-hidden="true">
                                    <path fill="currentColor"
                                          d="M12 17.27L18.18 21l-1.64-7.03L22 9.24l-7.19-.61L12 2L9.19 8.63L2 9.24l5.46 4.73L5.82 21z"/>
                                </svg>
                                {averageScore(reviews).toFixed(1)}
                                <span className={styles.srOnly}> average in this course.</span>
                            </span>
                        )}
                    </span>
                </h2>

                {totalCount > 1 && !memorial && <SortReviews onSort={refresh}/>}
            </div>}

            {totalCount >= MIN_REVIEWS_FOR_FILTERS && !memorial && (
                <ReviewFilters filter={filter} onChange={changeFilter} courses={courses} starCounts={starCounts}/>
            )}

            {reviewCount === 0 && totalCount > 0 && <div className={styles.empty}>
                <h3>No reviews match</h3>
                <button type="button" onClick={() => changeFilter(NO_FILTER)}>Show all reviews</button>
            </div>}

            {/* Older reviews may exist but aren't sent to the page, so this can't say "no reviews yet". */}
            {totalCount === 0 && <div className={styles.empty}>
                <h3>No recent {memorial ? "comments" : "reviews"}</h3>
                {!memorial && <p>Your review would help other students decide.</p>}
            </div>}

            {list.length > 0 && <div ref={listRef} className={styles.reviews}>
                {list}
                {hiddenCount > 0 && <div key={`more-${shownCount}`} ref={loadMoreRef} className={styles.loadMore} data-loading aria-hidden="true">
                    {Array.from({length: Math.min(hiddenCount, PLACEHOLDERS)}, (_, index) => <ReviewSkeleton key={index}/>)}
                </div>}
            </div>}
        </div>
    )
}
