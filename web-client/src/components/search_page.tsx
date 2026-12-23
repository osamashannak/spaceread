import type {ReactNode} from "react";
import PageTitle from "./page_title.tsx";
import SearchSuggestions from "./search_suggestions.tsx";
import styles from "../styles/pages/search_page.module.scss";

type SearchPageProps = {
    type: "professor" | "course",
    title: string,
    intro: string,
    universities?: ReactNode,
    search: ReactNode,
    children?: ReactNode,
};

// The professor and the course search share one structure.
export default function SearchPage({type, title, intro, universities, search, children}: SearchPageProps) {
    return (
        <div className={styles.page}>
            <PageTitle text={title}/>
            <p className={styles.intro}>{intro}</p>
            {universities}
            <div className={styles.search}>{search}</div>
            <SearchSuggestions type={type}/>
            {children}
        </div>
    );
}
