import dayjs from "dayjs";
import {GifPreview, ReviewAPI} from "../../typed/professor.ts";
import styles from "../../styles/components/professor/review.module.scss";
import card from "../../styles/components/professor/review_card.module.scss";
import {decodeHtmlEntities, formatRelativeTime} from "../../utils.tsx";
import {parseText} from "../../lib/emoji.ts";
import {memo, useEffect, useState} from "react";
import ReviewRating from "./review_rating.tsx";
import ReplySection from "./reply_section.tsx";
import ReviewOptions from "./review_options.tsx";
import {translateReview} from "../../api/professor.ts";
import {ReplyProvider} from "../provider/reply.tsx";
import {useToast} from "../provider/toast.tsx";
import ReplyComposeModal from "../modal/reply_compose_modal.tsx";
import GoogleAttribution from "../google_attribution.tsx";
import ReviewImage from "./review_image.tsx";
import PinLabel from "./pin_label.tsx";
import Linkify from "linkify-react";


type ReviewProps = ReviewAPI & {
    autoOpenReplies?: boolean;
    // On a memorial page: a comment with its author, and no rating, course or dislikes.
    memorial?: boolean;
}

const LINK_OPTIONS = {
    format: {
        url: (value: string) => (value.length > 50 ? value.slice(0, 50) + "…" : value).replace(/^(?:https?:\/\/)?(?:www\.)?/i, "")
    },
    target: "_blank",
    rel: "noreferrer",
    className: styles.adUrl
};

function Stars({score}: { score: number }) {
    return (
        <span className={card.stars} role="img" aria-label={`${score} out of 5 stars`}>
            {[1, 2, 3, 4, 5].map((star) => (
                <svg key={star} width="15" height="15" viewBox="0 0 24 24" aria-hidden="true"
                     className={star <= Math.round(score) ? undefined : card.emptyStar}>
                    <path fill="currentColor"
                          d="M12 17.27L18.18 21l-1.64-7.03L22 9.24l-7.19-.61L12 2L9.19 8.63L2 9.24l5.46 4.73L5.82 21z"/>
                </svg>
            ))}
        </span>
    );
}

// Memoized: liking, replying to or sorting one review must not re-render every other review.
export default memo(function Review(review: ReviewProps) {

    const [replyCompose, showReplyCompose] = useState(false);
    const [translatedText, setTranslatedText] = useState<string | null>(null);
    const [showOriginalText, setShowOriginalText] = useState(false);
    const [isTranslating, setIsTranslating] = useState(false);
    const [gifPreview, setGifPreview] = useState<GifPreview | null>(null);
    const toast = useToast();

    const originalText = review.text.trim();
    const isTranslated = translatedText !== null && !showOriginalText;
    const displayText = isTranslated ? translatedText : originalText;
    const courseName = review.course_name?.trim() || review.course_taken;

    useEffect(() => {
        const p = document.getElementById(`review_comment_${review.id}`);

        if (!p) return;

        parseText(p);

    }, [review.id, displayText]);

    useEffect(() => {
        if (review.gif) {
            const img = new Image();
            img.onload = () => {
                setGifPreview({
                    width: img.width,
                    height: img.height,
                    url: review.gif!
                });
            };
            img.src = review.gif;
        } else {
            setGifPreview(null);
        }
    }, [review.gif]);

    const onTranslate = async () => {
        if (translatedText) {
            setShowOriginalText(!showOriginalText);
            return;
        }

        setIsTranslating(true);
        const response = await translateReview(review.id);
        setIsTranslating(false);

        if (response) {
            setTranslatedText(decodeHtmlEntities(response.content));
        } else {
            toast.error("Couldn't translate this review. Try again in a moment.");
        }
    };

    const hasTitle = !review.memorial && Boolean(courseName || review.grade_received);
    const verdict = (
        <div className={card.verdict}>
            {!review.memorial && <Stars score={review.score}/>}
            <span>
                {review.memorial
                    ? <span className={card.author}>{review.self ? "You" : review.author}</span>
                    : review.positive ? "Recommended" : "Not recommended"}
                {" · "}
                <time
                    dateTime={review.created_at.toString()}
                    title={dayjs(review.created_at).format("MMM D, YYYY h:mm A")}
                >{formatRelativeTime(new Date(review.created_at))}</time>
            </span>
        </div>
    );

    return (
        <div id={`review-${review.id}`} className={`${card.card} ${review.fadeIn ? card.justPosted : ""}`}>
            <article>
                {review.pinned && <PinLabel text={review.memorial ? "Memorial note" : "Pinned"}/>}
                <div className={card.heading}>
                    <div className={card.about}>
                        {hasTitle && <div className={card.course}>
                            {courseName && <h3 title={review.course_taken}>{courseName}</h3>}
                            {review.grade_received && <span className={card.grade}>
                                <span className={card.srOnly}>Grade </span>{review.grade_received}
                            </span>}
                        </div>}

                        {!hasTitle && verdict}
                    </div>

                    <div className={card.menu}>
                        <ReviewOptions review={review} onTranslate={review.language !== "en" && !isTranslating ? onTranslate : undefined}
                                       isTranslated={isTranslated}/>
                    </div>
                </div>

                {hasTitle && verdict}

                <div className={card.body}>

                    <p dir={"auto"} id={`review_comment_${review.id}`} aria-busy={isTranslating}>
                        {review.memorial ? <Linkify options={LINK_OPTIONS}>{displayText}</Linkify> : displayText}
                    </p>

                    {review.attachment && <ReviewImage url={review.attachment.url}
                                                     width={review.attachment.width}
                                                     height={review.attachment.height}
                                                     mimeType={review.attachment.mime_type}/>}

                    {gifPreview && <ReviewImage url={gifPreview.url} width={gifPreview.width} height={gifPreview.height}
                                             previewable={false}/>}

                    {isTranslated && <GoogleAttribution/>}

                </div>

                <div className={card.actions}>
                    <div>
                        <ReviewRating dislikes={review.dislike_count} likes={review.like_count} id={review.id}
                                      self={review.rated} likesOnly={review.memorial}/>
                    </div>

                    <button type="button" className={styles.comment} aria-label={
                        review.reply_count > 0 ? `Reply, ${review.reply_count} so far` : "Reply"
                    } onClick={() => {
                        showReplyCompose(true);
                    }} onMouseDown={(e) => {
                        e.currentTarget.classList.add(styles.buttonClick);
                    }} onMouseUp={(e) => {
                        e.currentTarget.classList.remove(styles.buttonClick);
                    }} onMouseOut={(e) => {
                        e.currentTarget.classList.remove(styles.buttonClick);
                    }}>
                        <span className={styles.commentButton}>
                            <svg width={20} height={20} xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24">
                                <path fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round"
                                      d="M12 21a9 9 0 1 0-9-9c0 1.488.36 2.89 1 4.127L3 21l4.873-1c1.236.639 2.64 1 4.127 1"/>
                            </svg>
                            <span className={styles.iconBackground}></span>
                        </span>
                        {review.reply_count > 0 && <span className={styles.commentCount}>{review.reply_count}</span>}
                    </button>

                    {(review.verified || review.uaeu_origin) && <div className={card.origin}>
                        {review.verified && <span className={card.verified}
                                                  title={"The author of this review is verified as a student at UAEU."}>
                            <svg xmlns="http://www.w3.org/2000/svg" width="1.1em" height="1.1em" viewBox="0 0 24 24" aria-hidden="true">
                                <path fill="currentColor"
                                      d="m23 12l-2.44-2.79l.34-3.69l-3.61-.82l-1.89-3.2L12 2.96L8.6 1.5L6.71 4.69L3.1 5.5l.34 3.7L1 12l2.44 2.79l-.34 3.7l3.61.82L8.6 22.5l3.4-1.47l3.4 1.46l1.89-3.19l3.61-.82l-.34-3.69zm-12.91 4.72l-3.8-3.81l1.48-1.48l2.32 2.33l5.85-5.87l1.48 1.48z"/>
                            </svg>
                            UAEU Student
                        </span>}
                        {/* A verified student is from UAEU anyway, and phones only have room for one. */}
                        {review.uaeu_origin && !review.verified &&
                            <span className={styles.uaeuOrigin} title={"This review was posted from UAEU internet."}>
                                <svg xmlns="http://www.w3.org/2000/svg" width="1.1em" height="1.1em" viewBox="0 0 24 24">
                                    <path fill="currentColor"
                                          d="M16.36 14c.08-.66.14-1.32.14-2s-.06-1.34-.14-2h3.38c.16.64.26 1.31.26 2s-.1 1.36-.26 2m-5.15 5.56c.6-1.11 1.06-2.31 1.38-3.56h2.95a8.03 8.03 0 0 1-4.33 3.56M14.34 14H9.66c-.1-.66-.16-1.32-.16-2s.06-1.35.16-2h4.68c.09.65.16 1.32.16 2s-.07 1.34-.16 2M12 19.96c-.83-1.2-1.5-2.53-1.91-3.96h3.82c-.41 1.43-1.08 2.76-1.91 3.96M8 8H5.08A7.92 7.92 0 0 1 9.4 4.44C8.8 5.55 8.35 6.75 8 8m-2.92 8H8c.35 1.25.8 2.45 1.4 3.56A8 8 0 0 1 5.08 16m-.82-2C4.1 13.36 4 12.69 4 12s.1-1.36.26-2h3.38c-.08.66-.14 1.32-.14 2s.06 1.34.14 2M12 4.03c.83 1.2 1.5 2.54 1.91 3.97h-3.82c.41-1.43 1.08-2.77 1.91-3.97M18.92 8h-2.95a15.7 15.7 0 0 0-1.38-3.56c1.84.63 3.37 1.9 4.33 3.56M12 2C6.47 2 2 6.5 2 12a10 10 0 0 0 10 10a10 10 0 0 0 10-10A10 10 0 0 0 12 2"/>
                                </svg>
                                <span>UAEU</span>
                            </span>}
                    </div>}
                </div>

            </article>
            <ReplyProvider>
                {replyCompose &&
                    <ReplyComposeModal id={review.id} author={review.author} comment={review.text} op={review.self}
                                  created_at={review.created_at} showReplyCompose={showReplyCompose}
                                  reviewId={review.id}/>}

                {review.reply_count > 0 && <div className={card.replies}>
                    <ReplySection reviewId={review.id} comments={review.reply_count} op={review.self}
                                  autoOpen={review.autoOpenReplies}/>
                </div>}
            </ReplyProvider>
        </div>
    );
});
