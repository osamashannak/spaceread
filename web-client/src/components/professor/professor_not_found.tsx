import {useMemo} from "react";
import {Link} from "react-router-dom";
import styles from "../../styles/pages/search_page.module.scss";
import {UniversityContext} from "../../context/university.ts";
import {similarProfessors} from "../../lib/similar_professors.ts";
import {universities} from "../../lib/universities.ts";
import type {ProfessorItem} from "../../typed/searchbox.ts";
import ChevronIcon from "../chevron_icon.tsx";
import RowLink from "../row_link.tsx";
import SearchBox from "../searchbox.tsx";
import SearchSuggestions from "../search_suggestions.tsx";
import SubjectIcon from "../subject_icon.tsx";

// Long enough for nearly any email. The address can have anything in it.
const MAX_EMAIL_LENGTH = 60;

type ProfessorNotFoundProps = {
    email: string,
    university: string,
    // Everyone at the university with a page.
    professors: ProfessorItem[],
};

/**
 * Leads to the professor that somebody was probably looking for, or to a place to look for them. Their page can also
 * be hidden, so this never says more than that there's no page.
 */
export default function ProfessorNotFound({email, university, professors}: ProfessorNotFoundProps) {
    const similar = useMemo(() => similarProfessors(professors, email), [professors, email]);
    const context = useMemo(() => ({university, setUniversity() {}}), [university]);
    const shortName = universities.find(({name}) => name === university)?.shortName ?? "";
    const shownEmail = email.length > MAX_EMAIL_LENGTH ? `${email.slice(0, MAX_EMAIL_LENGTH)}…` : email.toLowerCase();

    return (
        <div className={styles.notFound}>
            <section className={styles.panel}>
                <h1>Professor not found</h1>
                <p className={styles.copy}>
                    There’s no page for <strong>{shownEmail}</strong>. Check it for a typo, or search by name.
                </p>
                <div className={styles.search}>
                    <UniversityContext.Provider value={context}>
                        <SearchBox type="professor" placeholder={`Search ${shortName} professors`}/>
                    </UniversityContext.Provider>
                </div>
            </section>
            {similar.length > 0 ? (
                <section className={styles.suggestions}>
                    <h2>Similar names</h2>
                    <div className={styles.items}>
                        {similar.map(({name, email}) => (
                            <Link key={email} className={styles.item} viewTransition to={`/professor/${email}`} state={{heading: name}}>
                                <span className={styles.text}>
                                    <strong>{name}</strong>
                                    <span>{email}</span>
                                </span>
                                <ChevronIcon/>
                            </Link>
                        ))}
                    </div>
                </section>
            ) : <SearchSuggestions type="professor" university={university}/>}
            <div className={styles.planner}>
                <RowLink icon={<SubjectIcon name="school"/>} viewTransition to="/professor">Search another university</RowLink>
            </div>
        </div>
    );
}
