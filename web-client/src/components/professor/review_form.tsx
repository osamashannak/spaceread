import {useCallback, useEffect, useMemo, useRef, useState} from "react";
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
import ReviewFormFooter from "./review_form_footer.tsx";
import {useDispatch} from "react-redux";
import {addReview} from "../../redux/slice/professor_slice.ts";
import EmojiSelector from "../lexical_editor/emoji_selector.tsx";
import ReviewAttachment from "./review_attachment.tsx";
import ReviewStarInput from "./review_star_input.tsx";
import ReviewSubmittedNotice from "./review_submitted_notice.tsx";
import ReviewSubmitProgress from "./review_submit_progress.tsx";
import ReviewTip from "./review_tip.tsx";
import {useModal} from "../../context/modal.ts";
import FlaggedModal from "../modal/flagged_modal.tsx";
import {preloadFlaggedModalImage} from "../../lib/flagged_modal_image.ts";
import {runWithRecaptchaRetry} from "../../lib/recaptcha.ts";
import {useToast} from "../../context/toast.ts";
import {getCoursesList} from "../../api/course.ts";
import type {CourseItem} from "../../typed/searchbox.ts";
import {createSearchIndex, searchPreparedIndex} from "../../lib/search.ts";
import {trackGifEvent} from "../../lib/klipy.ts";
import {isReviewTooLong, MAX_REVIEW_LENGTH, reviewLength} from "../../lib/review_length.ts";
import {collectReviewClientFingerprint} from "../../lib/browser_fingerprint.ts";
import Dropdown from "../dropdown.tsx";

const DEFAULT_PROFESSOR_COURSE_LIMIT = 12;
const PROFESSOR_COURSE_SEARCH_LIMIT = 6;
const CATALOG_COURSE_SEARCH_LIMIT = 8;
const COURSE_SUGGESTION_LIMIT = 12;
const HAS_REVIEWED_KEY = "has_reviewed";

function normalizeCourseTag(value: string): string {
    return value.replace(/\s+/g, "").toUpperCase();
}

function uniqueCoursesByTag(courses: CourseItem[]): CourseItem[] {
    const seen = new Set<string>();
    const uniqueCourses: CourseItem[] = [];

    for (const course of courses) {
        const tag = normalizeCourseTag(course.tag);
        if (!tag || seen.has(tag)) continue;

        seen.add(tag);
        uniqueCourses.push({
            ...course,
            tag,
        });
    }

    return uniqueCourses;
}

const GRADES = ["A", "B", "C", "D", "F"].map((grade) => ({value: grade, name: grade}));
// Only worth offering once there is a grade to take back.
const GRADES_OR_NONE = [...GRADES, {value: "", name: "None"}];

export default function ReviewForm(props: { courses: string[] | null; courseOptions?: CourseItem[]; professorEmail: string; university: string; canReview: boolean }) {
    // The server requires the course for these. It can't go by the email address, because a few of them have typos.
    const asksForCourse = props.university === "United Arab Emirates University";
    const [details, setDetails] = useState<ReviewFormDraft>({
        score: undefined,
        comment: "",
        positive: undefined,
        attachment: undefined,
        course_taken: "",
        grade_received: "",
    });

    const [submitting, setSubmitting] = useState<boolean | null>(
        !props.canReview ? null : false
    );
    // Only the star row shows until a star is chosen, so reviews stay near the top of the page.
    const [expanded, setExpanded] = useState(false);
    // Only until their first review in this browser.
    const [withTip, setWithTip] = useState(() => localStorage.getItem(HAS_REVIEWED_KEY) !== "true");
    const [showCourseMenu, setShowCourseMenu] = useState(false);
    const [courseCatalog, setCourseCatalog] = useState<CourseItem[]>([]);
    const [courseCatalogLoaded, setCourseCatalogLoaded] = useState(false);
    const [courseCatalogLoading, setCourseCatalogLoading] = useState(false);
    const [mode, setMode] = useState<"GUEST" | "VERIFIED">(localStorage.getItem("is_verified_student") === "true" ? "VERIFIED" : "GUEST");
    const [emojiOpen, setEmojiOpen] = useState(false);
    const [submitProgressLabel, setSubmitProgressLabel] = useState("Posting review...");
    const {executeRecaptcha} = useGoogleReCaptcha();

    const [activeError, setActiveError] = useState<string | null>(null);

    const commentRef = useRef<LexicalEditor | null | undefined>(null);
    const dispatch = useDispatch();
    const comboboxRef = useRef<HTMLDivElement>(null);
    const reviewRef = useRef<ReviewAPI | null>(null);
    const courseCatalogRequestRef = useRef<Promise<void> | null>(null);

    const attachmentUploadRef = useRef<Promise<string | undefined> | null>(null);
    const lastAttachmentUploadErrorToastAt = useRef(0);

    const modal = useModal();
    const {error: showToastError} = useToast();

    useEffect(() => {
        if (props.canReview) {
            preloadFlaggedModalImage();
        }
    }, [props.canReview]);

    const professorCourseTags = useMemo(
        () => Array.from(new Set((props.courses || []).map(normalizeCourseTag).filter(Boolean))),
        [props.courses]
    );

    const courseCatalogByTag = useMemo(() => {
        const coursesByTag = new Map<string, CourseItem>();
        for (const course of courseCatalog) {
            coursesByTag.set(normalizeCourseTag(course.tag), course);
        }
        return coursesByTag;
    }, [courseCatalog]);

    const professorCourseItems = useMemo<CourseItem[]>(
        () => {
            const providedNames = new Map((props.courseOptions || []).map(course => [normalizeCourseTag(course.tag), course.name]));
            return professorCourseTags.map(tag => ({
                tag,
                name: courseCatalogByTag.get(tag)?.name?.trim() || providedNames.get(tag)?.trim() || "",
            }));
        },
        [courseCatalogByTag, professorCourseTags, props.courseOptions]
    );

    const professorCourseIndex = useMemo(
        () => createSearchIndex(professorCourseItems, "course"),
        [professorCourseItems]
    );

    const catalogCourseIndex = useMemo(
        () => createSearchIndex(courseCatalog, "course"),
        [courseCatalog]
    );

    const courseSuggestions = useMemo<CourseItem[]>(() => {
        const query = details.course_taken.trim();

        if (!query) {
            return professorCourseItems.slice(0, DEFAULT_PROFESSOR_COURSE_LIMIT);
        }

        const professorMatches = searchPreparedIndex(
            professorCourseIndex,
            query,
            PROFESSOR_COURSE_SEARCH_LIMIT
        ) as CourseItem[];
        const professorTags = new Set(professorCourseItems.map(course => normalizeCourseTag(course.tag)));

        const catalogMatches = (searchPreparedIndex(
            catalogCourseIndex,
            query,
            CATALOG_COURSE_SEARCH_LIMIT + professorMatches.length
        ) as CourseItem[]).filter(course => !professorTags.has(normalizeCourseTag(course.tag)));

        return uniqueCoursesByTag([...professorMatches, ...catalogMatches]).slice(0, COURSE_SUGGESTION_LIMIT);
    }, [catalogCourseIndex, details.course_taken, professorCourseIndex, professorCourseItems]);

    const ensureCourseCatalogLoaded = useCallback(() => {
        if (courseCatalogLoaded || courseCatalogRequestRef.current) return;

        setCourseCatalogLoading(true);
        const request = getCoursesList()
            .then(courses => {
                if (courses) {
                    setCourseCatalog(uniqueCoursesByTag(courses));
                    setCourseCatalogLoaded(true);
                }
            })
            .finally(() => {
                setCourseCatalogLoading(false);
                courseCatalogRequestRef.current = null;
            });

        courseCatalogRequestRef.current = request;
    }, [courseCatalogLoaded]);

    useEffect(() => {
        if (props.canReview && asksForCourse) {
            ensureCourseCatalogLoaded();
        }
    }, [ensureCourseCatalogLoaded, props.canReview, asksForCourse]);

    const clearError = () => {
        if (activeError) setActiveError(null);
    };

    // Hides the form again. Anything already written is kept in case the student comes back to it.
    const collapseForm = () => {
        setDetails(prev => ({...prev, score: undefined}));
        setActiveError(null);
        setShowCourseMenu(false);
        setEmojiOpen(false);
        setExpanded(false);
        document.getElementById("review-rating-1")?.focus();
    };

    const showAttachmentUploadError = useCallback(() => {
        const now = Date.now();
        if (now - lastAttachmentUploadErrorToastAt.current < 1500) return;

        lastAttachmentUploadErrorToastAt.current = now;
        showToastError("Attachment failed to upload. Try again.");
    }, [showToastError]);

    useEffect(() => {
        function handleClickOutside(event: MouseEvent) {
            if (comboboxRef.current && !comboboxRef.current.contains(event.target as Node)) {
                setShowCourseMenu(false);
            }
        }
        document.addEventListener("mousedown", handleClickOutside);
        return () => document.removeEventListener("mousedown", handleClickOutside);
    }, []);

    useEffect(() => {
        if (showCourseMenu) {
            ensureCourseCatalogLoaded();
        }
    }, [ensureCourseCatalogLoaded, showCourseMenu]);

    useEffect(() => {
        const handleStorageChange = () => {
            const isVerified = localStorage.getItem("is_verified_student") === "true";
            if (isVerified && mode === 'GUEST') {
                setMode('VERIFIED');
            }
        };
        window.addEventListener("storage", handleStorageChange);
        return () => window.removeEventListener("storage", handleStorageChange);
    }, [mode]);

    useEffect(() => {
        if (details.attachment && activeError === 'comment') {
            setActiveError(null);
        }
    }, [details.attachment, activeError]);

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
            // The photo can be removed or replaced while it uploads. Its result doesn't count after that.
            // Every chosen photo has its own preview URL, so that tells them apart.
            const upload: Promise<string | undefined> = uploadImageAttachment(att.src)
                .then((id) => {
                    if (!id) throw new Error("upload failed");
                    setDetails(prev =>
                        prev.attachment?.url === att.url ? {...prev, attachment: {...prev.attachment, id}} : prev
                    );
                    return attachmentUploadRef.current === upload ? id : undefined;
                })
                .catch(() => {
                    if (attachmentUploadRef.current === upload) showAttachmentUploadError();
                    setDetails(prev =>
                        prev.attachment?.url === att.url ? {...prev, attachment: undefined} : prev
                    );
                    return undefined;
                });
            attachmentUploadRef.current = upload;

            setDetails(prev =>
                prev.attachment?.url === att.url ? { ...prev, attachment: { ...prev.attachment, id: "UPLOADING" } } : prev
            );
        }
    }, [details.attachment, showAttachmentUploadError])

    async function ensureAttachmentUploaded(): Promise<string | undefined> {
        const att = details.attachment;
        if (!att) return undefined;

        if (att.id && att.id !== "UPLOADING" && att.id !== "READY") {
            return att.id;
        }

        let attempts = 0;
        while (!attachmentUploadRef.current && attempts < 10) {
            await new Promise(resolve => setTimeout(resolve, 100)); // wait 100ms
            attempts++;
        }

        const p = attachmentUploadRef.current;
        if (!p) {
            console.error("Upload promise never initialized.");
            return undefined;
        }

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
        localStorage.setItem(HAS_REVIEWED_KEY, "true");
        setWithTip(false);
        setSubmitting(null);
        dispatch(
            addReview({
                sort_index: review.sort_index,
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
                grade_received: review.grade_received,
                course_taken: review.course_taken,
                course_name: review.course_name,
                positive: review.positive,
                id: review.id,
                gif: details.gif ? details.gif.url : undefined,
                flagged: !!review.flagged,
                verified: review.verified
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
        setActiveError(null);
        let firstErrorField = null;

        const hasText = details.comment && details.comment.trim().length > 0;
        const hasAttachment = !!details.attachment;
        if ((!hasText && !hasAttachment) || isReviewTooLong(details.comment ?? "")) {
            firstErrorField = 'comment';
        }

        if (!firstErrorField && asksForCourse) {
            const courseRegex = /^[A-Z]{3,4}\d{3}$/;
            if (!details.course_taken || !courseRegex.test(details.course_taken.trim())) {
                firstErrorField = 'course';
            }
        }

        if (!firstErrorField && details.positive === undefined) {
            firstErrorField = 'positive';
        }

        if (firstErrorField) {
            setActiveError(firstErrorField);

            const element = document.getElementById(`field-${firstErrorField}`);
            element?.scrollIntoView({ behavior: 'smooth', block: 'center' });

            return;
        }

        setSubmitProgressLabel("Posting review...");
        setSubmitting(true);

        // @ts-expect-error Clarity is not defined
        clarity("set", "ReviewSubmitted", "true");
        window.scrollTo(0, 0);
        const fingerprintPromise = collectReviewClientFingerprint();

        let finalAttachmentId = details.attachment?.id;

        if (details.attachment) {
            const uploadedId = await ensureAttachmentUploaded();

            if (!uploadedId) {
                showAttachmentUploadError();
                setSubmitProgressLabel("Posting review...");
                setSubmitting(false);
                return;
            }

            finalAttachmentId = uploadedId;
            setSubmitProgressLabel("Posting review...");
        }

        const clientFingerprint = await fingerprintPromise.catch(() => undefined);

        const result = await runWithRecaptchaRetry(
            executeRecaptcha,
            "new_review",
            token => postReview({
                text: details.comment!,
                score: details.score!,
                positive: details.positive!,
                professor_email: props.professorEmail,
                recaptcha_token: token,
                client_fingerprint: clientFingerprint,
                attachment: finalAttachmentId,
                gif: details.gif ? details.gif.url : undefined,
                course_taken: details.course_taken.trim(),
                grade_received: details.grade_received,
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

    const commentErrorId = activeError === "comment" ? "review-comment-error" : undefined;
    const positiveErrorId = activeError === "positive" ? "review-positive-error" : undefined;

    return (
        <>
            <ReviewSubmitProgress active={submitting === true} label={submitProgressLabel}/>

            <section
                className={`${styles.reviewForm} ${styles.starReviewForm} ${expanded ? "" : styles.starReviewFormClosed}`}
                aria-busy={submitting}
                onClick={event => {
                    event.preventDefault();
                }}
            >
                {!submitting &&
                    <ReviewStarInput
                        value={details.score}
                        onChange={(score) => {
                            setDetails(prev => ({...prev, score}));
                            setExpanded(true);
                        }}
                    />
                }

                <div className={styles.reviewFormBody} hidden={!expanded}>
                    {withTip && <ReviewTip/>}
                    {/*{!submitting && asksForCourse && <>
                        {
                            mode === "GUEST" ?  <div className={styles.privacyNotice} onClick={(e) => {
                                e.stopPropagation();
                                modal.openModal(StudentVerifyModal, {
                                    mode,
                                    setMode
                                })
                            }}><svg xmlns="http://www.w3.org/2000/svg" width="1.1em" height="1.1em" viewBox="0 0 24 24">
                                <path fill="currentColor"
                                      d="M11 7h2v2h-2zm0 4h2v6h-2zm1-9C6.48 2 2 6.48 2 12s4.48 10 10 10s10-4.48 10-10S17.52 2 12 2m0 18c-4.41 0-8-3.59-8-8s3.59-8 8-8s8 3.59 8 8s-3.59 8-8 8"/>
                            </svg>
                                <span>Your student status isn't verified. <u>Click here to verify.</u></span>
                            </div> : <div className={styles.verifiedBadge}>
                                <svg xmlns="http://www.w3.org/2000/svg" width="1.1em" height="1.1em" viewBox="0 0 24 24"><path fill="currentColor" d="M19 3H5c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h14c1.1 0 2-.9 2-2V5c0-1.1-.9-2-2-2m-8.29 13.29a.996.996 0 0 1-1.41 0L5.71 12.7a.996.996 0 1 1 1.41-1.41L10 14.17l6.88-6.88a.996.996 0 1 1 1.41 1.41z"/></svg>
                                <span>Your student status is verified.</span>
                            </div>
                        }
                    </>}*/}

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
                        <div id="field-comment" style={{ position: 'relative' }} onClick={() => commentRef.current?.focus()}>

                            {activeError === 'comment' && (
                                <div id={commentErrorId} className={styles.errorTooltip} role="alert">
                                    {length > MAX_REVIEW_LENGTH ? `Please keep it to ${MAX_REVIEW_LENGTH} characters` : "Please write a review"}
                                </div>
                            )}

                            <div className={styles.postEditor}>
                                <CustomPlainTextPlugin
                                    placeholder={<div className={styles.postPlaceholder}>What was your
                                        experience?</div>}
                                    contentEditable={
                                        <div className={styles.postContentContainer}>
                                            <ContentEditable
                                                style={{outline: "none"}}
                                                role={"textbox"}
                                                ariaLabel="Review text"
                                                aria-invalid={activeError === 'comment' || undefined}
                                                ariaDescribedBy={
                                                    commentErrorId
                                                        ? `review-comment-length ${commentErrorId}`
                                                        : "review-comment-length"
                                                }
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

                                        if(f.trim().length > 0) clearError();
                                    }}
                                />
                            </div>

                            <div id="review-comment-length" className={lengthStyle} aria-live="polite">
                                <div>
                                    <span>
                                        {details.comment?.trim() ? length : 0}
                                    </span>
                                    <span>/{MAX_REVIEW_LENGTH}</span>
                                </div>
                            </div>
                        </div>

                        <ReviewAttachment details={details} setDetails={setDetails}/>
                        <EmojiSelector open={emojiOpen}/>
                    </LexicalComposer>

                    {!submitting && (
                        <ReviewFormFooter
                            details={details}
                            emojiOpen={emojiOpen}
                            setDetails={setDetails}
                            setEmojiOpen={setEmojiOpen}
                        />
                    )}

                    {asksForCourse && !submitting && <div className={styles.courseDetails}>
                        <div ref={comboboxRef} className={styles.comboboxWrapper} id="field-course" style={{ position: 'relative' }}>

                            {activeError === 'course' && (
                                <div className={styles.errorTooltip}>
                                    Must be 4 letters & 3 numbers (e.g. MATH110)
                                </div>
                            )}

                            <label className={styles.inputTitle}>Course taken</label>
                            <input
                                type="text"
                                className={styles.comboboxInput}
                                placeholder="e.g. MATH110"
                                value={details.course_taken}
                                onChange={(e) => {
                                    setDetails(prev => ({...prev, course_taken: e.target.value.toUpperCase()}));
                                    setShowCourseMenu(true);
                                    ensureCourseCatalogLoaded();
                                    clearError();
                                }}
                                onFocus={() => {
                                    setShowCourseMenu(true);
                                    ensureCourseCatalogLoaded();
                                }}
                                onClick={(event) => {
                                    event.stopPropagation();
                                    setShowCourseMenu(true);
                                    ensureCourseCatalogLoaded();
                                }}
                            />

                            {showCourseMenu && (
                                <div className={styles.comboboxMenu}>
                                    {courseSuggestions.length > 0 ? (
                                        courseSuggestions.map((course) => (
                                            <div
                                                key={course.tag}
                                                className={styles.comboboxItem}
                                                onClick={() => {
                                                    setDetails(prev => ({...prev, course_taken: course.tag}));
                                                    setShowCourseMenu(false);
                                                }}
                                            >
                                                <span className={styles.comboboxCourseTag}>{course.tag}</span>
                                                {course.name && (
                                                    <span className={styles.comboboxCourseName}>{course.name}</span>
                                                )}
                                            </div>
                                        ))
                                    ) : (
                                        <div className={styles.noResults}>
                                            {courseCatalogLoading ? "Loading courses..." : "No matches."}
                                        </div>
                                    )}
                                </div>
                            )}
                        </div>

                        <Dropdown label="Grade (optional)" labelClassName={styles.inputTitle} placeholder="Select"
                                  options={details.grade_received ? GRADES_OR_NONE : GRADES} value={details.grade_received ?? ""} align="fill"
                                  buttonClassName={styles.selectButton}
                                  onChange={(grade) => setDetails(prev => ({...prev, grade_received: grade}))}>
                            {(button, list) => <div className={styles.inputField}>{button}{list}</div>}
                        </Dropdown>
                    </div>}

                    {!submitting && <div className={styles.inputField} id="field-positive">

                        {activeError === 'positive' && (
                            <div id={positiveErrorId} className={styles.errorTooltip} role="alert">
                                Please select an option
                            </div>
                        )}

                        <span className={styles.inputTitle} id="recommend-label">Would you recommend?</span>

                        <div className={styles.recommendGroup} role="group" aria-labelledby="recommend-label">
                            <button
                                type="button"
                                aria-pressed={details.positive === true}
                                onClick={() => {
                                    setDetails(prev => ({...prev, positive: true}));
                                    clearError();
                                }}
                                className={`${styles.recommendBtn} ${details.positive === true ? styles.btnYesActive : ""}`}
                            >
                                <span>👍</span> Yes
                            </button>

                            <button
                                type="button"
                                aria-pressed={details.positive === false}
                                onClick={() => {
                                    setDetails(prev => ({...prev, positive: false}));
                                    clearError();
                                }}
                                className={`${styles.recommendBtn} ${details.positive === false ? styles.btnNoActive : ""}`}
                            >
                                <span>👎</span> No
                            </button>
                        </div>
                    </div>}


                    <div className={styles.submitButtonWrapper}>
                        <button
                            type="button"
                            className={`${styles.formSubmitText} ${
                                submitting
                                    ? styles.veryDisabledFormSubmit
                                    // Change: We allow the button to be clicked even if invalid, so we can show tooltips
                                    : styles.enabledFormSubmit
                            }`}
                            disabled={submitting}
                            onClick={async event => {
                                event.stopPropagation();
                                if (submitting || !props.canReview) return;
                                await handleSubmit();
                            }}
                        >
                            <span>Post</span>
                        </button>
                        {!submitting &&
                            <button type="button" className={styles.cancelButton} onClick={collapseForm}>Cancel</button>}
                    </div>

                    <div className={styles.disclaimer} onClick={e => e.stopPropagation()}>
                        By posting, you agree to our <a href={"/terms-of-service"} target={"_blank"}>Terms of Service</a>, <a href={"/privacy"} target={"_blank"}>Privacy Policy</a>, and <a href={"/guidelines"} target={"_blank"}>Community Guidelines</a>.
                        <br/>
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
                </div>
            </section>
        </>
    );
}
