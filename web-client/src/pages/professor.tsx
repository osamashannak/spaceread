import einstein from "../assets/images/einstien.png";
import {useEffect, useRef, useState} from "react";
import styles from "../styles/pages/professor.module.scss";
import listStyles from "../styles/components/professor/review_list.module.scss";
import {getProfessor} from "../api/professor.ts";
import {useLocation, useNavigationType, useParams} from "react-router-dom";
import Skeleton from "react-loading-skeleton";
import 'react-loading-skeleton/dist/skeleton.css'
import {useDispatch, useSelector, useStore} from "react-redux";
import {clearProfessor, refreshProfessor, selectProfessor, setProfessor} from "../redux/slice/professor_slice.ts";
import type {RootState} from "../redux/store.ts";
import {ProfessorAPI, ProfessorHistory} from "../typed/professor.ts";
import ReviewSkeleton from "../components/skeletons/review.tsx";
import DisabledReviewForm from "../components/professor/disabled_review_form.tsx";
import BackArrow from "../components/backarrow.tsx";
import PageMetadata from "../components/page_metadata.tsx";
import {professorPageText} from "../lib/page_metadata_text.ts";
import {headingFromState} from "../lib/view_transition.ts";
import RatingSummary from "../components/professor/rating_summary.tsx";
import {averageScore} from "../lib/review_filters.ts";
import {useRowsToKeepPlace} from "../lib/scroll_memory.ts";
import ReviewForm from "../components/professor/review_form.tsx";
import ReviewSection from "../components/professor/review_section.tsx";

// The least height a review takes up, with the gap below it.
const REVIEW_HEIGHT = 165;

// Shown until the reviews are ready, so the page fills in place.
function ReviewSkeletons({count}: { count: number }) {
    return (
        <div className={listStyles.list} aria-hidden="true">
            <div className={listStyles.heading}><h2><Skeleton width={120}/></h2></div>
            <div className={listStyles.chips}>
                <div className={listStyles.chipsSkeleton}><Skeleton height={36} borderRadius={10}/></div>
            </div>
            <div className={listStyles.reviews}>
                {Array.from({length: count}, (_, index) => <ReviewSkeleton key={index}/>)}
            </div>
        </div>
    );
}

function reviewIdFromHash(hash: string) {
    let value = hash.replace(/^#/, "").trim();

    try {
        value = decodeURIComponent(value);
    } catch {
        return "";
    }

    return /^\d+$/.test(value) ? value : "";
}

export default function Professor() {
    const {email} = useParams();
    const location = useLocation();

    const dispatch = useDispatch();
    const professorState = useSelector(selectProfessor);
    const latestReq = useRef<symbol | null>(null);
    const lastScrolledReviewTarget = useRef("");
    // The route email the API confirmed does not exist (404), so the page can be kept out of search results.
    const [missingEmail, setMissingEmail] = useState<string | null>(null);

    const store = useStore<RootState>();
    // A refresh, or the back button.
    const isReturning = useNavigationType() === "POP";
    // The professor whose page was complete from the start, so nothing on it should play its entrance.
    const completeAtOnce = useRef(professorState.professor?.email.toLowerCase());

    const professor = professorState.professor as ProfessorAPI | undefined | null;
    const focusedReviewId = reviewIdFromHash(location.hash);
    const professorEmail = professor?.email ?? "";
    const heading = headingFromState(location.state);
    const rowsToKeepPlace = useRowsToKeepPlace(REVIEW_HEIGHT);

    useEffect(() => {
        if (!email) {
            dispatch(setProfessor(null));
            return;
        }

        const ac = new AbortController();
        // Returning to the page that is still in memory: leave it up, and update it once fresh data is here.
        const isShowing = isReturning
            && store.getState().professor.professor?.email.toLowerCase() === email.toLowerCase();
        if (!isShowing) dispatch(clearProfessor());

        const reqToken = Symbol("professor");
        latestReq.current = reqToken;

        (async () => {
            try {
                const data = await getProfessor(email.toLowerCase(), ac);
                if (ac.signal.aborted || latestReq.current !== reqToken) return;
                setMissingEmail(data === null ? email : null);
                dispatch(isShowing && data ? refreshProfessor(data) : setProfessor(data));
            } catch (err: any) {
                if (err?.name === "AbortError" || ac.signal.aborted || latestReq.current !== reqToken) return;
                setMissingEmail(null);
                // Better the page as it was than none, when the connection is gone.
                if (isShowing) return;
                dispatch(setProfessor(null));
            }
        })();

        return () => {
            ac.abort();
        }
        // How the reader got here only matters at the moment they arrive.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [dispatch, email]);


    useEffect(() => {
        if (professor) {

            const professorHistory = JSON.parse(localStorage.getItem("professorHistory") || "[]") as ProfessorHistory[];

            const professorIndex = professorHistory.findIndex((prof) => prof.email === professor.email);

            if (professorIndex !== -1) {
                professorHistory.splice(professorIndex, 1);
            }

            professorHistory.unshift({
                name: professor.name,
                email: professor.email,
                university: professor.university,
                date: new Date()
            });

            if (professorHistory.length > 10) {
                professorHistory.pop();
            }

            localStorage.setItem("professorHistory", JSON.stringify(professorHistory));
        }
    }, [professor]);

    useEffect(() => {
        if (!professorEmail || !focusedReviewId) return;

        const scrollTarget = `${professorEmail}:${focusedReviewId}`;
        if (lastScrolledReviewTarget.current === scrollTarget) return;

        let attempts = 0;
        let timeout: number | undefined;

        const scrollToReview = () => {
            const element = document.getElementById(`review-${focusedReviewId}`);
            if (element) {
                element.scrollIntoView({behavior: "smooth", block: "center"});
                lastScrolledReviewTarget.current = scrollTarget;
                return;
            }

            attempts++;
            if (attempts < 12) {
                timeout = window.setTimeout(scrollToReview, 100);
            }
        }

        scrollToReview();

        return () => {
            if (timeout) window.clearTimeout(timeout);
        }
    }, [focusedReviewId, professorEmail]);

    const isStale = email && professor && professor.email.toLowerCase() !== email.toLowerCase();

    if (professor === undefined || isStale) {
        // The loaded page below starts with the same elements under the same key, so the heading stays put
        // when the data arrives. Replacing it would cut its glide short.
        return (

            <div key={email} className={styles.profPage}>
                <PageMetadata
                    title="Professor Reviews & Ratings · SpaceRead"
                    description="Read student reviews and ratings for professors at UAE universities on SpaceRead."
                />
                <BackArrow text={"Professor"} />

                <section className={styles.professorHead}>
                    <div className={styles.profIdentity}>
                        <p className={styles.universityName} style={{width: "210px"}}><Skeleton/></p>
                        {heading
                            ? <h1 className="gliding-heading">{heading}</h1>
                            : <h1 style={{width: "150px"}}><Skeleton/></h1>}
                        <p className={styles.collegeName} style={{width: "130px"}}><Skeleton/></p>
                    </div>

                    <div className={styles.summarySkeleton}><Skeleton height={92} borderRadius={14}/></div>
                </section>

                <DisabledReviewForm/>

                <ReviewSkeletons count={Math.max(3, rowsToKeepPlace)}/>

            </div>
        );
    }

    if (professor === null) {
        if (typeof window !== "undefined" && (window as any).clarity) {
            (window as any).clarity("set", "NoProfessor", "true");
        }

        return (

            <div className={styles.profPage}>
                <PageMetadata
                    title="Professor Unavailable · SpaceRead"
                    description="This professor profile is unavailable. Search the professor directory to find reviews and ratings on SpaceRead."
                    noIndex={missingEmail !== null && missingEmail === email}
                />
                <BackArrow text={"Professor"} />
                <div className={styles.professorNotFound}>
                    <div>
                        <span>Professor not found</span>
                    </div>
                    <img src={einstein} alt={""}/>
                </div>
            </div>
        );
    }

    const {reviews} = professor;
    // The API's average doesn't include a review posted just now, which matters when it's the first one.
    const score = professor.score > 0 || reviews.length === 0 ? professor.score : averageScore(reviews);

    return (
        <div key={email} className={styles.profPage}>
            <PageMetadata {...professorPageText(professor)}/>
            <BackArrow text={"Professor"} />

            <section className={styles.professorHead}>
                <div className={styles.profIdentity}>
                    <p className={styles.universityName}>{professor.university}</p>
                    <h1 className="gliding-heading">{professor.name}</h1>
                    <p className={styles.collegeName}>{professor.college}</p>
                </div>

                {reviews.length > 0 && <RatingSummary score={score} reviews={reviews}
                                                      still={completeAtOnce.current === email?.toLowerCase()}/>}
            </section>

            <ReviewForm courses={professor.courses} courseOptions={professor.course_options}
                        professorEmail={professor.email} canReview={!professor.reviewed}/>

            <ReviewSection
                professorReviews={reviews}
                focusedReviewId={focusedReviewId}
                relatedReviews={professor.similar_professors}
                minVisible={rowsToKeepPlace}
            />

        </div>
    );
}
