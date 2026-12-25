import type {ReactNode} from "react";
import SearchDirectory from "./search_directory.tsx";
import SearchSuggestions from "./search_suggestions.tsx";
import styles from "../styles/pages/search_page.module.scss";

type SearchPageProps = {
    type: "professor" | "course",
    title: string,
    search: ReactNode,
    planner: ReactNode,
    // Goes in the panel, below the search.
    children?: ReactNode,
};

// The professor and the course search share one structure.
export default function SearchPage({type, title, search, planner, children}: SearchPageProps) {
    return (
        <div className={styles.page}>
            <section className={styles.panel}>
                <h1>{title}</h1>
                <div className={styles.search}>{search}</div>
                {children}
            </section>
            {planner}
            <SearchSuggestions type={type}/>
            <SearchDirectory type={type}/>
        </div>
    );
}
