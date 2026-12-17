import styles from "../styles/pages/professor.module.scss";
import lookupStyles from "../styles/pages/lookup.module.scss";
import PageTitle from "../components/page_title.tsx";
import SearchBox from "../components/searchbox.tsx";
import UniversitySelector from "../components/professor/university_selector.tsx";
import {universities} from "../lib/universities.ts";
import {createContext, type FormEvent, useEffect, useRef, useState} from "react";
import PageMetadata from "../components/page_metadata.tsx";
import {prepareProfessorRequest, submitProfessorRequest} from "../api/professor.ts";
import {useToast} from "../components/provider/toast.tsx";

export type GlobalContent = {
    university: string | null,
    setUniversity: (c: string) => void
}
export const UniversityContext = createContext<GlobalContent>({
    setUniversity(_c: string): void {
    }, university: null
});

type ProfessorRequestDraft = {
    professorName: string;
    professorEmail: string;
    college: string;
};

const emptyProfessorRequestDraft: ProfessorRequestDraft = {
    professorName: "",
    professorEmail: "",
    college: "",
};

// Typing devices get the cursor in the search box; phones keep the keyboard closed until tapped.
function prefersAutoFocus() {
    return typeof window.matchMedia === "function"
        && window.matchMedia("(hover: hover) and (pointer: fine)").matches;
}

function optionalValue(value: string) {
    const trimmed = value.trim();
    return trimmed ? trimmed : undefined;
}

export default function ProfessorLookup() {

    const selectedUniversity = localStorage.getItem("selectedUniversity");

    const [university, setUniversity] = useState(selectedUniversity);
    const requestNameRef = useRef<HTMLInputElement | null>(null);
    const universityName = universities.find((item) => item.name === university)?.name ?? university;
    const [requestOpen, setRequestOpen] = useState(false);
    const [requestDraft, setRequestDraft] = useState<ProfessorRequestDraft>(emptyProfessorRequestDraft);
    const [requestSubmitting, setRequestSubmitting] = useState(false);
    const toast = useToast();

    useEffect(() => {
        if (!university) return;

        localStorage.setItem("selectedUniversity", university);
    }, [university]);

    useEffect(() => {
        if (!requestOpen) return;

        void prepareProfessorRequest();
    }, [requestOpen]);

    const updateRequestDraft = (field: keyof ProfessorRequestDraft, value: string) => {
        setRequestDraft((current) => ({
            ...current,
            [field]: value,
        }));
    };

    const toggleProfessorRequest = () => {
        setRequestOpen((current) => !current);
    };

    const requestMissingProfessor = (query: string) => {
        setRequestDraft((current) => ({...current, professorName: query.slice(0, 120)}));
        setRequestOpen(true);

        window.setTimeout(() => {
            requestNameRef.current?.focus({preventScroll: true});
            requestNameRef.current?.scrollIntoView({block: "center", behavior: "smooth"});
        }, 0);
    };

    const handleRequestSubmit = async (event: FormEvent<HTMLFormElement>) => {
        event.preventDefault();

        if (!university) {
            toast.error("Select a university first.");
            return;
        }

        if (!requestDraft.professorName.trim()) {
            toast.error("Add the professor name.");
            return;
        }

        setRequestSubmitting(true);

        const response = await submitProfessorRequest({
            professor_name: requestDraft.professorName.trim(),
            university,
            professor_email: optionalValue(requestDraft.professorEmail),
            college: optionalValue(requestDraft.college),
        });

        setRequestSubmitting(false);

        if (!response?.success) {
            toast.error("Request failed. Try again in a moment.");
            return;
        }

        setRequestDraft(emptyProfessorRequestDraft);
        setRequestOpen(false);
        toast.success("Request sent. We will add them after checking the details.");
    };

    return (
        <>
            <PageMetadata
                title="Professor Reviews for UAE Universities · SpaceRead"
                description="Find student reviews and ratings for professors at UAE universities. Choose your university and search by professor name on SpaceRead."
                canonicalPath="/professor"
            />
            <div className={lookupStyles.lookupPage}>
                <PageTitle text="Professors"/>
                <p className={lookupStyles.lookupIntro}>
                    Find student experiences before registration, then leave yours after class.
                </p>
                <div className={lookupStyles.lookupStats} aria-label="Professor review highlights">
                    <span className={lookupStyles.lookupStat}><strong>30k+</strong> reviews posted</span>
                    <span className={lookupStyles.lookupStat}><strong>Anonymous</strong> reviews</span>
                    <span className={lookupStyles.lookupStat}><strong>{universities.length}</strong> universities</span>
                </div>

                <section className={lookupStyles.lookupPanel}>
                    <UniversityContext.Provider value={{university, setUniversity}}>
                        <p className={lookupStyles.panelLabel}>Your university</p>
                        <UniversitySelector/>

                        <p className={`${lookupStyles.panelLabel} ${lookupStyles.panelLabelSpaced}`}>
                            {university ? `Searching ${universityName}` : "Search professors"}
                        </p>
                        {university ? (
                            <SearchBox
                                type={"professor"}
                                placeholder={"Search by professor name or email"}
                                autoFocus={prefersAutoFocus()}
                                onRequestMissing={requestMissingProfessor}
                            />
                        ) : (
                            <div className={lookupStyles.searchPlaceholder} aria-hidden="true">
                                <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24">
                                    <path fill="currentColor"
                                          d="m18.9 20.3l-5.6-5.6q-.75.6-1.725.95T9.5 16q-2.725 0-4.612-1.888T3 9.5q0-2.725 1.888-4.612T9.5 3q2.725 0 4.612 1.888T16 9.5q0 1.1-.35 2.075T14.7 13.3l5.625 5.625q.275.275.275.675t-.3.7q-.275.275-.7.275t-.7-.275ZM9.5 14q1.875 0 3.188-1.313T14 9.5q0-1.875-1.313-3.188T9.5 5Q7.625 5 6.312 6.313T5 9.5q0 1.875 1.313 3.188T9.5 14Z"/>
                                </svg>
                                <span>Choose a university above</span>
                            </div>
                        )}
                    </UniversityContext.Provider>
                </section>

                <section className={styles.professorRequestSection}>
                    <div className={styles.professorRequestInline}>
                        <span>Missing professor?</span>
                        <button
                            type="button"
                            className={styles.professorRequestButton}
                            onClick={toggleProfessorRequest}
                            aria-expanded={requestOpen}
                        >
                            {requestOpen ? "Close" : "Request add"}
                        </button>
                    </div>
                    {requestOpen && (
                        <form className={styles.professorRequestForm} onSubmit={handleRequestSubmit}>
                            <input
                                ref={requestNameRef}
                                value={requestDraft.professorName}
                                onChange={(event) => updateRequestDraft("professorName", event.target.value)}
                                maxLength={120}
                                placeholder="Professor name"
                                aria-label="Professor name"
                            />
                            <input
                                value={requestDraft.professorEmail}
                                onChange={(event) => updateRequestDraft("professorEmail", event.target.value)}
                                maxLength={254}
                                placeholder="Email (optional)"
                                aria-label="Professor email"
                                inputMode="email"
                            />
                            <input
                                value={requestDraft.college}
                                onChange={(event) => updateRequestDraft("college", event.target.value)}
                                maxLength={500}
                                placeholder="College (optional)"
                                aria-label="College"
                            />
                            <button
                                type="submit"
                                className={styles.professorRequestSubmit}
                                disabled={requestSubmitting}
                            >
                                {requestSubmitting ? "Sending..." : "Send"}
                            </button>
                        </form>
                    )}
                </section>
            </div>
        </>
    )
}
