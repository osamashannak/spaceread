import styles from "../styles/pages/professor.module.scss";
import SearchPage from "../components/search_page.tsx";
import SearchBox from "../components/searchbox.tsx";
import UniversitySelector from "../components/professor/university_selector.tsx";
import {universities} from "../lib/universities.ts";
import {chooseUniversity} from "../lib/chosen_university.ts";
import {createContext, type FormEvent, useEffect, useRef, useState} from "react";
import PlannerLink from "../components/planner_link.tsx";
import PageMetadata from "../components/page_metadata.tsx";
import {PROFESSOR_LOOKUP_TEXT} from "../lib/page_metadata_text.ts";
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

    const [university, setUniversity] = useState<string | null>(selectedUniversity ?? universities[0].name);
    const requestNameRef = useRef<HTMLInputElement | null>(null);
    const shortName = universities.find((item) => item.name === university)?.shortName ?? "";
    const [requestOpen, setRequestOpen] = useState(false);
    const [requestDraft, setRequestDraft] = useState<ProfessorRequestDraft>(emptyProfessorRequestDraft);
    const [requestSubmitting, setRequestSubmitting] = useState(false);
    const toast = useToast();

    useEffect(() => {
        if (!university) return;

        chooseUniversity(university);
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

    const request = (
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
    );

    return (
        <>
            <PageMetadata {...PROFESSOR_LOOKUP_TEXT}/>
            <UniversityContext.Provider value={{university, setUniversity}}>
                <SearchPage
                    type="professor"
                    title="Professors"
                    intro={`30k+ anonymous reviews from ${universities.length} universities`}
                    universities={<UniversitySelector/>}
                    search={
                        <SearchBox
                            type={"professor"}
                            placeholder={`Search ${shortName} professors`}
                            autoFocus={prefersAutoFocus()}
                            onRequestMissing={requestMissingProfessor}
                        />
                    }
                >
                    {/* The planner only has UAEU's classes. */}
                    {university === universities[0].name && <PlannerLink/>}
                    {request}
                </SearchPage>
            </UniversityContext.Provider>
        </>
    )
}
