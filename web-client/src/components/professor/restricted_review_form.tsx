import {useCallback, useEffect, useRef, useState} from "react";
import {useGoogleReCaptcha} from "react-google-recaptcha-v3";
import styles from "../../styles/components/professor/review_form.module.scss";
import {ReviewAPI, ReviewFormDraft} from "../../typed/professor.ts";
import {
    deleteReview,
    postReview,
    RECAPTCHA_BROWSER_ERROR_CODE,
    uploadImageAttachment,
} from "../../api/professor.ts";
import {LexicalComposer} from "@lexical/react/LexicalComposer";
import {ContentEditable} from "@lexical/react/LexicalContentEditable";
import {HistoryPlugin} from "@lexical/react/LexicalHistoryPlugin";
import {EmojiNode} from "../lexical_editor/emoji_node.ts";
import CustomPlainTextPlugin from "../lexical_editor/custom_plaintext_plugin.tsx";
import {OnChangePlugin} from "@lexical/react/LexicalOnChangePlugin";
import {$getRoot, LexicalEditor} from "lexical";
import {EditorRefPlugin} from "@lexical/react/LexicalEditorRefPlugin";
import {useDispatch} from "react-redux";
import {addReview} from "../../redux/slice/professor_slice.ts";
import EmojiSelector from "../lexical_editor/emoji_selector.tsx";
import ReviewAttachment from "./review_attachment.tsx";
import ReviewSubmittedNotice from "./review_submitted_notice.tsx";
import ReviewSubmitProgress from "./review_submit_progress.tsx";
import {useModal} from "../provider/modal.tsx";
import FlaggedModal, {preloadFlaggedModalImage} from "../modal/flagged_modal.tsx";
import {runWithRecaptchaRetry} from "../../lib/recaptcha.ts";
import {useToast} from "../provider/toast.tsx";
import {trackGifEvent} from "../../lib/klipy.ts";
import {MAX_REVIEW_LENGTH, reviewLength} from "../../lib/review_length.ts";

export default function RestrictedReviewForm(props: { professorEmail: string; canReview: boolean }) {
    const [details, setDetails] = useState<ReviewFormDraft>({
        score: 5,
        comment: "",
        positive: true, course_taken: "", gif: undefined, grade_received: "",
        attachment: undefined
    });

    const [submitting, setSubmitting] = useState<boolean | null>(
        !props.canReview ? null : false
    );
    const [submitProgressLabel, setSubmitProgressLabel] = useState("Posting review...");

    const {executeRecaptcha} = useGoogleReCaptcha();
    const commentRef = useRef<LexicalEditor | null | undefined>(null);
    const dispatch = useDispatch();

    const reviewRef = useRef<ReviewAPI | null>(null);

    const attachmentUploadRef = useRef<Promise<string | undefined> | null>(null);
    const lastAttachmentUploadErrorToastAt = useRef(0);

    const modal = useModal();
    const {error: showToastError} = useToast();

    useEffect(() => {
        if (props.canReview) {
            preloadFlaggedModalImage();
        }
    }, [props.canReview]);

    const showAttachmentUploadError = useCallback(() => {
        const now = Date.now();
        if (now - lastAttachmentUploadErrorToastAt.current < 1500) return;

        lastAttachmentUploadErrorToastAt.current = now;
        showToastError("Attachment failed to upload. Try again.");
    }, [showToastError]);

    useEffect(() => {
        const att = details.attachment;
        if (!att) {
            attachmentUploadRef.current = null;
            return;
        }

        if (att.id && att.id !== "READY" && att.id !== "UPLOADING") {
            attachmentUploadRef.current = Promise.resolve(att.id);
            return;
        }

        if (att.id === "READY") {
            setDetails(prev =>
                prev.attachment ? {...prev, attachment: {...prev.attachment, id: "UPLOADING"}} : prev
            );

            attachmentUploadRef.current = uploadImageAttachment(att.src)
                .then((id) => {
                    if (!id) throw new Error("upload failed");
                    setDetails(prev =>
                        prev.attachment ? {...prev, attachment: {...prev.attachment, id}} : prev
                    );
                    return id;
                })
                .catch(() => {
                    showAttachmentUploadError();
                    setDetails(prev => ({...prev, attachment: undefined}));
                    return undefined;
                });
        }
    }, [details.attachment?.src, showAttachmentUploadError])

    function formFilled() {
        return (
            (details.comment?.trim() || details.attachment) &&
            details.score &&
            details.positive !== undefined
        );
    }


    async function ensureAttachmentUploaded(): Promise<string | undefined> {
        const att = details.attachment;
        if (!att) return undefined;
        if (att.id && att.id !== "UPLOADING") return att.id; // already uploaded
        const p = attachmentUploadRef.current;
        if (!p) return undefined;
        return await p;
    }

    function finalizeSubmission() {
        const review = reviewRef.current;

        if (!review) {
            showToastError("There was an error submitting your review. Please try again.");
            setSubmitting(false);
            return;
        }

        trackGifEvent(details.gif, "onsent");
        setSubmitting(null);

        dispatch(
            addReview({
                sort_index: review.sort_index,
                course_taken: "", grade_received: "", verified: false,
                uaeu_origin: review.uaeu_origin,
                fadeIn: true,
                self: true,
                rated: null,
                reply_count: 0,
                language: review.language,
                attachment: details.attachment,
                author: "User",
                created_at: review.created_at,
                dislike_count: 0,
                like_count: 0,
                text: review.text ?? "",
                score: review.score,
                positive: review.positive,
                id: review.id,
                gif: details.gif ? details.gif.url : undefined,
                flagged: !!review.flagged
            })
        );
    }

    function editReview() {
        const review = reviewRef.current;
        if (!review) return;

        (async () => {
            await deleteReview(review.id);
        })()

        reviewRef.current = null;
        setSubmitProgressLabel("Posting review...");
        setSubmitting(false);
    }

    async function submitReview() {
        setSubmitProgressLabel("Posting review...");
        setSubmitting(true);

        // @ts-expect-error Clarity is not defined
        clarity("set", "ReviewSubmitted", "true");

        window.scrollTo(0, 0);

        if (details.attachment) {
            const uploadedId = await ensureAttachmentUploaded();
            if (!uploadedId) {
                // @ts-expect-error Clarity is not defined
                clarity("set", "ReviewFailed", "true");
                showAttachmentUploadError();
                setSubmitProgressLabel("Posting review...");
                setSubmitting(false);
                return;
            }
            setSubmitProgressLabel("Posting review...");
        }

        const result = await runWithRecaptchaRetry(
            executeRecaptcha,
            "new_review",
            token => postReview({
                course_taken: "", grade_received: "",
                text: details.comment!,
                score: details.score!,
                positive: details.positive!,
                professor_email: props.professorEmail,
                recaptcha_token: token,
                attachment: details.attachment?.id, // guaranteed uploaded if present
                gif: details.gif ? details.gif.url : undefined,
            }),
            response => response?.kind === "error" && response.code === RECAPTCHA_BROWSER_ERROR_CODE,
        );

        if (!result || result.kind === "error") {
            // @ts-expect-error Clarity is not defined
            clarity("set", "ReviewFailed", "true");
            const securityCheckFailed = !result || result.code === RECAPTCHA_BROWSER_ERROR_CODE;
            showToastError(
                securityCheckFailed
                    ? "The security check couldn't be completed. Check your connection and try submitting again."
                    : "There was an error submitting your review. Please try again.",
            );
            setSubmitting(false);
            return;
        }

        const review = result.review;
        reviewRef.current = review;

        if (review.flagged) {
            setSubmitProgressLabel("Posting review...");
            modal.openModal(FlaggedModal, {
                warning: review.warning,
                finalizeSubmission: finalizeSubmission,
                editReview: editReview,
            });
            return;
        }

        finalizeSubmission();

    }

    async function handleSubmit() {
        await submitReview();
    }

    if (submitting === null) {
        return <ReviewSubmittedNotice justSubmitted={Boolean(reviewRef.current)}/>;
    }

    const length = reviewLength(details.comment ?? "");
    let lengthStyle = styles.commentLength;
    if (length > MAX_REVIEW_LENGTH) {
        lengthStyle += ` ${styles.commentLengthWarning}`;
    } else if (length === MAX_REVIEW_LENGTH) {
        lengthStyle += ` ${styles.commentLengthPerfect}`;
    } else if (length > 0) {
        lengthStyle += ` ${styles.commentLengthGood}`;
    }

    return (
        <>
            <ReviewSubmitProgress active={submitting === true} label={submitProgressLabel}/>

            <section
                className={styles.reviewForm}
                onClick={event => {
                    event.preventDefault();
                }}
            >
                <LexicalComposer
                    initialConfig={{
                        namespace: "lexical",
                        theme: {
                            rtl: styles.postRTL,
                            ltr: styles.postLTR,
                            paragraph: styles.postParagraph,
                            link: styles.postLink,
                        },
                        editable: !submitting,
                        nodes: [EmojiNode],
                        onError: error => console.log(error),
                    }}
                >
                    <div onClick={() => commentRef.current?.focus()}>
                        <div className={styles.postEditor}>
                            <CustomPlainTextPlugin
                                placeholder={<div className={styles.postPlaceholder}>Write a comment</div>}
                                contentEditable={
                                    <div className={styles.postContentContainer}>
                                        <ContentEditable
                                            style={{outline: "none"}}
                                            role={"textbox"}
                                            spellCheck={"true"}
                                            className={styles.postContent}
                                        />
                                    </div>
                                }
                            />
                            <HistoryPlugin/>
                            <EditorRefPlugin editorRef={commentRef}/>
                            <OnChangePlugin
                                onChange={editorState => {
                                    let f = "";

                                    editorState.read(() => {
                                        f = $getRoot().getTextContent();
                                    });

                                    setDetails(prevDetails => ({
                                        ...prevDetails,
                                        comment: f,
                                    }));
                                }}
                            />
                        </div>

                        <div className={lengthStyle}>
                            <div>
                                <span>{details.comment?.trim() ? length : 0}</span>
                                <span>/{MAX_REVIEW_LENGTH}</span>
                            </div>
                        </div>
                    </div>

                    <ReviewAttachment details={details} setDetails={setDetails}/>

                    <EmojiSelector/>
                </LexicalComposer>


                <div className={styles.submitButtonWrapper}>
                    <div
                        title={"Post"}
                        className={
                            submitting
                                ? styles.veryDisabledFormSubmit
                                : formFilled()
                                    ? styles.enabledFormSubmit
                                    : styles.disabledFormSubmit
                        }
                        onClick={async event => {
                            event.stopPropagation();
                            if (submitting || !props.canReview) return;
                            if (length > MAX_REVIEW_LENGTH) {
                                showToastError(`Please keep it to ${MAX_REVIEW_LENGTH} characters.`);
                                return;
                            }
                            if (!formFilled()) {
                                const invalidFields = Array.from(document.querySelectorAll("input:invalid"));
                                const score = invalidFields.find(field => field.id === "score-field");

                                if (score) {
                                    // @ts-expect-error types are not up-to-date
                                    score.reportValidity();
                                    return;
                                }

                                if (invalidFields.length > 1) {
                                    // @ts-expect-error types are not up-to-date
                                    invalidFields[0].reportValidity();
                                }

                                return;
                            }
                            await handleSubmit();
                        }}
                    >
                        <span>Post</span>
                    </div>
                </div>

                <div className={styles.disclaimer} onClick={e => e.stopPropagation()}>
                    This site is protected by reCAPTCHA and the Google{" "}
                    <a href="https://policies.google.com/privacy" target={"_blank"}>
                        Privacy Policy
                    </a>{" "}
                    and{" "}
                    <a href="https://policies.google.com/terms" target={"_blank"}>
                        Terms of Service
                    </a>{" "}
                    apply.
                </div>
            </section>
        </>
    );
}
