import styles from "../styles/pages/search_page.module.scss";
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
        <>
            <div className={styles.request}>
                <span>Can’t find your professor?</span>
                <button type="button" onClick={toggleProfessorRequest} aria-expanded={requestOpen}>
                    {requestOpen ? "Close" : "Ask us to add them"}
                </button>
            </div>
            {requestOpen && (
                <form className={styles.requestForm} onSubmit={handleRequestSubmit}>
                    <label>
                        Professor’s name
                        <input
                            ref={requestNameRef}
                            value={requestDraft.professorName}
                            onChange={(event) => updateRequestDraft("professorName", event.target.value)}
                            maxLength={120}
                        />
                    </label>
                    <label>
                        <span>Email <small>(optional)</small></span>
                        <input
                            value={requestDraft.professorEmail}
                            onChange={(event) => updateRequestDraft("professorEmail", event.target.value)}
                            maxLength={254}
                            inputMode="email"
                        />
                    </label>
                    <label>
                        <span>College <small>(optional)</small></span>
                        <input
                            value={requestDraft.college}
                            onChange={(event) => updateRequestDraft("college", event.target.value)}
                            maxLength={500}
                        />
                    </label>
                    <button type="submit" disabled={requestSubmitting}>
                        {requestSubmitting ? "Sending..." : "Send request"}
                    </button>
                </form>
            )}
        </>
    );

    return (
        <>
            <PageMetadata {...PROFESSOR_LOOKUP_TEXT}/>
            <UniversityContext.Provider value={{university, setUniversity}}>
                <SearchPage
                    type="professor"
                    title="Find a professor"
                    search={
                        <SearchBox
                            type={"professor"}
                            placeholder={`Search ${shortName} professors`}
                            autoFocus={prefersAutoFocus()}
                            onRequestMissing={requestMissingProfessor}
                        />
                    }
                    // The planner only has UAEU's classes.
                    planner={university === universities[0].name && <PlannerLink/>}
                >
                    <UniversitySelector/>
                    {request}
                </SearchPage>
            </UniversityContext.Provider>
        </>
    )
}
