import {useEffect, useState} from "react";
import {Input} from "@/components/ui/input";
import {type AdminCatalogProfessor, listAdminCatalogProfessors} from "@/lib/admin_api";
import {count} from "@/lib/format";
import styles from "./professor_picker.module.scss";

/** Finds a professor who is already listed. */
export function ProfessorPicker({exclude, placeholder, onPick}: { exclude?: string; placeholder: string; onPick: (professor: AdminCatalogProfessor) => void }) {
    const [search, setSearch] = useState("");
    const [results, setResults] = useState<AdminCatalogProfessor[] | null>(null);
    const text = search.trim();

    useEffect(() => {
        if (text.length < 2) return setResults(null);
        const controller = new AbortController();
        const timer = window.setTimeout(() => {
            listAdminCatalogProfessors(controller.signal, {search: text, sort: "reviews"})
                .then(response => setResults(response.professors.filter(item => item.email !== exclude).slice(0, 6)))
                .catch(() => undefined);
        }, 250);
        return () => {
            window.clearTimeout(timer);
            controller.abort();
        };
    }, [exclude, text]);

    return (
        <div className={styles.picker}>
            <Input aria-label={placeholder} dir="auto" placeholder={placeholder} type="search" value={search} onChange={event => setSearch(event.target.value)}/>
            {results?.map(professor => (
                <button className={styles.option} key={professor.email} type="button" onClick={() => onPick(professor)}>
                    <div><strong dir="auto">{professor.name}</strong><span>{professor.university} · {professor.email}</span></div>
                    <span>{count(professor.review_count, "review")}</span>
                </button>
            ))}
            {results?.length === 0 && <p className={styles.none}>No professor found.</p>}
        </div>
    );
}
