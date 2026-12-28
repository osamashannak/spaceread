import {useEffect, useRef, useState} from "react";
import styles from "../styles/pages/professor.module.scss";
import listStyles from "../styles/components/professor/review_list.module.scss";
import {getProfessor, getProfessorsList} from "../api/professor.ts";
import {useLocation, useNavigate, useParams} from "react-router-dom";
import Skeleton from "react-loading-skeleton";
import 'react-loading-skeleton/dist/skeleton.css'
import {useDispatch, useSelector} from "react-redux";
import {clearProfessor, savedProfessor, selectProfessor, setProfessor} from "../redux/slice/professor_slice.ts";
import {ProfessorAPI, ProfessorHistory} from "../typed/professor.ts";
import type {ProfessorItem} from "../typed/searchbox.ts";
import ReviewSkeleton from "../components/skeletons/review.tsx";
import TextSkeleton from "../components/skeletons/text.tsx";
import DisabledReviewForm from "../components/professor/disabled_review_form.tsx";
import BackArrow from "../components/backarrow.tsx";
import PageMetadata from "../components/page_metadata.tsx";
import {professorPageText} from "../lib/page_metadata_text.ts";
import {headingFromState} from "../lib/view_transition.ts";
import RatingSummary from "../components/professor/rating_summary.tsx";
import {averageScore} from "../lib/review_filters.ts";
import {useRowsToKeepPlace} from "../lib/scroll_memory.ts";
import ReviewForm from "../components/professor/review_form.tsx";
import MemorialForm from "../components/professor/memorial_form.tsx";
import {isMemorial} from "../lib/memorial_professors.ts";
import {professorWithSameEmail} from "../lib/similar_professors.ts";
import {useChosenUniversity} from "../lib/chosen_university.ts";
import {universityOfEmail} from "../lib/universities.ts";
import ReviewSection from "../components/professor/review_section.tsx";
import LoadError from "../components/load_error.tsx";
import ProfessorNotFound from "../components/professor/professor_not_found.tsx";

// The least height a review takes up, with the gap below it.
const REVIEW_HEIGHT = 165;

// Shown until the reviews are ready, so the page fills in place.
function ReviewSkeletons({count, memorial}: { count: number, memorial: boolean }) {
    return (
        <div className={listStyles.list} aria-hidden="true">
            <div className={listStyles.heading}><h2><Skeleton width={120}/></h2></div>
            {!memorial && <div className={listStyles.chips}>
                <div className={listStyles.chipsSkeleton}><Skeleton height={36} borderRadius={10}/></div>
            </div>}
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
    const memorial = isMemorial(email);
    const location = useLocation();
    const navigate = useNavigate();

    const dispatch = useDispatch();
    const professorState = useSelector(selectProfessor);
    const latestReq = useRef<symbol | null>(null);
    const isFirstPage = useRef(true);
    const lastScrolledReviewTarget = useRef("");
    // The route email that couldn't be loaded, to tell it apart from a professor who doesn't exist. Both are null in the store.
    const [failedEmail, setFailedEmail] = useState<string | null>(null);
    const [requestVersion, setRequestVersion] = useState(0);
    // Everyone at the university, to find the ones like a professor who doesn't exist.
    const [others, setOthers] = useState<ProfessorItem[]>([]);
    const ownUniversity = universityOfEmail(email ?? "")?.name;
    const chosenUniversity = useChosenUniversity().name;
    const university = ownUniversity ?? chosenUniversity;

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

        setFailedEmail(null);

        const ac = new AbortController();
        // After a refresh, the chosen order and filter still apply to this professor.
        const previous = isFirstPage.current ? savedProfessor(email) : null;
        if (!previous) dispatch(clearProfessor());

        const reqToken = Symbol("professor");
        latestReq.current = reqToken;

        (async () => {
            try {
                const data = await getProfessor(email.toLowerCase(), ac);
                const others = data === null ? await getProfessorsList(university) ?? [] : [];
                if (ac.signal.aborted || latestReq.current !== reqToken) return;
                isFirstPage.current = false;

                // Without the university in the address, it could be somebody else with the same name.
                const meant = ownUniversity && professorWithSameEmail(others, email);
                if (meant) {
                    navigate(`/professor/${meant.email}`, {replace: true, state: {heading: meant.name}});
                    return;
                }

                setOthers(others);
                dispatch(setProfessor(data));
            } catch (err) {
                if ((err instanceof Error && err.name === "AbortError") || ac.signal.aborted || latestReq.current !== reqToken) return;
                isFirstPage.current = false;
                if (!previous) setFailedEmail(email);
                // Without a connection, a refresh shows the reviews that were already here.
                dispatch(setProfessor(previous));
            }
        })();

        return () => {
            ac.abort();
        }
    }, [dispatch, email, requestVersion, navigate, ownUniversity, university]);


    useEffect(() => {
        if (professor && !isMemorial(professor.email)) {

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

    if (failedEmail !== null && failedEmail === email) {
        return (
            <div className={styles.profPage}>
                <PageMetadata
                    title="Professor Reviews & Ratings · SpaceRead"
                    description="Read student reviews and ratings for professors at UAE universities on SpaceRead."
                    noIndex={memorial}
                />
                <BackArrow text={"Professor"} />
                <div className={styles.loadError}>
                    <LoadError title="We couldn't load this professor" onRetry={() => setRequestVersion(version => version + 1)}/>
                </div>
            </div>
        );
    }

    if (professor === undefined || isStale) {
        // The loaded page below starts with the same elements under the same key, so the heading stays put
        // when the data arrives. Replacing it would cut its glide short.
        const known = email ? savedProfessor(email) : null;

        return (

            <div key={email} className={styles.profPage} data-loading>
                <PageMetadata
                    title="Professor Reviews & Ratings · SpaceRead"
                    description="Read student reviews and ratings for professors at UAE universities on SpaceRead."
                    noIndex={memorial}
                />
                <BackArrow text={"Professor"} />

                <section className={styles.professorHead}>
                    <div className={styles.profIdentity}>
                        <p className={styles.universityName} style={{width: "210px"}}><Skeleton/></p>
                        {heading
                            ? <h1 className="gliding-heading">{memorial && "Dr. "}{heading}</h1>
                            : <h1><TextSkeleton text={known?.name} width={150}/></h1>}
                        <p className={styles.collegeName}><TextSkeleton text={known?.college} width={130}/></p>
                    </div>

                    {!memorial && <div className={styles.summarySkeleton}><Skeleton height={92} borderRadius={14}/></div>}
                </section>

                <DisabledReviewForm/>

                <ReviewSkeletons count={Math.max(3, rowsToKeepPlace)} memorial={memorial}/>

            </div>
        );
    }

    if (professor === null) {
        if (typeof window !== "undefined" && window.clarity) {
            window.clarity("set", "NoProfessor", "true");
        }

        return (

            <div className={styles.profPage}>
                <PageMetadata
                    title="Professor Not Found · SpaceRead"
                    description="The requested professor could not be found on SpaceRead."
                    noIndex
                />
                <BackArrow text={"Professor"} />
                <ProfessorNotFound email={email ?? ""} university={university} professors={others}/>
            </div>
        );
    }

    const {reviews} = professor;
    // The API's average doesn't include a review posted just now, which matters when it's the first one.
    const score = professor.score > 0 || reviews.length === 0 ? professor.score : averageScore(reviews);

    return (
        <div key={email} className={styles.profPage}>
            {memorial
                ? <PageMetadata title={`${professor.name} · ${professor.university} · SpaceRead`} description="" noIndex/>
                : <PageMetadata {...professorPageText(professor)}/>}
            <BackArrow text={"Professor"} />

            <section className={styles.professorHead}>
                <div className={styles.profIdentity}>
                    <p className={styles.universityName}>{professor.university}</p>
                    <h1 className="gliding-heading">{memorial && "Dr. "}{professor.name}</h1>
                    <p className={styles.collegeName}>{professor.college}</p>
                </div>

                {reviews.length > 0 && !memorial && <RatingSummary score={score} reviews={reviews}/>}
            </section>

            {memorial
                ? <MemorialForm professorEmail={professor.email} canReview={!professor.reviewed}/>
                : <ReviewForm courses={professor.courses} courseOptions={professor.course_options} university={professor.university}
                              professorEmail={professor.email} canReview={!professor.reviewed}/>}

            <ReviewSection
                professorReviews={reviews}
                focusedReviewId={focusedReviewId}
                relatedReviews={memorial ? undefined : professor.similar_professors?.filter((other) => !isMemorial(other.professor_email))}
                memorial={memorial}
                minVisible={rowsToKeepPlace}
            />

        </div>
    );
}
