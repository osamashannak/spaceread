import {useEffect, useId, useState} from "react";
import Skeleton from "react-loading-skeleton";
import {Link} from "react-router-dom";
import styles from "../styles/components/search_directory.module.scss";
import {useChosenUniversity} from "../lib/chosen_university.ts";
import {collegeGroups, ROWS_SHOWN, subjectGroups, type Group} from "../lib/directory_lists.ts";
import ChevronIcon from "./chevron_icon.tsx";
import SubjectIcon from "./subject_icon.tsx";

// Kept until the site is closed, so coming back to the search shows them right away.
const loaded = new Map<string, Group[]>();

function Card({group: {name, icon, note, rows}}: { group: Group }) {
    const [isOpen, setIsOpen] = useState(false);
    const listId = useId();
    const heading = (
        <>
            <span className={styles.tile}><SubjectIcon name={icon}/></span>
            <span className={styles.name}>
                {name}
                {note && <small>{note}</small>}
            </span>
        </>
    );

    return (
        <section className={styles.card} data-open={isOpen || undefined}>
            <h3>
                {rows.length > ROWS_SHOWN ? (
                    <button type="button" className={styles.heading} aria-expanded={isOpen} aria-controls={listId}
                            onClick={() => setIsOpen(!isOpen)}>
                        {heading}
                        <ChevronIcon/>
                    </button>
                ) : <span className={styles.heading}>{heading}</span>}
            </h3>
            <ul id={listId}>
                {(isOpen ? rows : rows.slice(0, ROWS_SHOWN)).map((row) => (
                    <li key={row.to}>
                        <Link viewTransition to={row.to} state={{heading: row.name}}>
                            <span className={styles.name}>
                                {row.name}
                                {isOpen && row.detail && <small>{row.detail}</small>}
                            </span>
                            <span className={styles.value}>{row.value}</span>
                        </Link>
                    </li>
                ))}
            </ul>
        </section>
    );
}

function PlaceholderCard() {
    return (
        <div className={styles.card} aria-hidden="true">
            <div className={styles.heading}>
                <span className={styles.tile}/>
                <span className={styles.name}><Skeleton width={110}/></span>
            </div>
            {Array.from({length: ROWS_SHOWN}, (_, index) => (
                <div key={index} className={styles.placeholderRow}><Skeleton width={120 + index * 37 % 50}/></div>
            ))}
        </div>
    );
}

// Where to look without a name in mind: the best-rated professors of each college, or the courses of each subject.
export default function SearchDirectory({type}: { type: "professor" | "course" }) {
    const university = useChosenUniversity().name;
    const key = type === "course" ? type : university;
    const [shown, setShown] = useState(() => ({key, groups: loaded.get(key)}));
    // On a phone, a few come first.
    const [showAll, setShowAll] = useState(false);

    useEffect(() => {
        let active = true;
        (async () => {
            const groups = loaded.get(key) ?? await (type === "course" ? subjectGroups() : collegeGroups(university));
            // None can also mean the connection failed, so that is asked again next time.
            if (groups.length > 0) loaded.set(key, groups);
            if (!active) return;

            setShown({key, groups});
            setShowAll(false);
        })();
        return () => {
            active = false;
        };
    }, [key, type, university]);

    // Another university's stay until the new ones are here, so the page keeps its height.
    const {groups} = shown;
    if (groups?.length === 0) return null;

    return (
        <section className={`${styles.directory} ${type === "course" ? styles.codes : ""}`} aria-busy={!groups}>
            <h2>{type === "course" ? "Browse by subject" : "Top rated by college"}</h2>
            <div className={styles.cards} data-all={showAll || undefined}>
                {groups
                    ? groups.map((group) => <Card key={shown.key + group.name} group={group}/>)
                    : Array.from({length: 4}, (_, index) => <PlaceholderCard key={index}/>)}
            </div>
            {groups && groups.length > 4 && !showAll && (
                <button type="button" className={styles.more} onClick={() => setShowAll(true)}>
                    Show all {groups.length} {type === "course" ? "subjects" : "colleges"}
                </button>
            )}
        </section>
    );
}
