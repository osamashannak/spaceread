import {useEffect, useState} from "react";
import Skeleton from "react-loading-skeleton";
import {Link} from "react-router-dom";
import styles from "../styles/pages/search_page.module.scss";
import {useChosenUniversity} from "../lib/chosen_university.ts";
import {useMediaQuery} from "../lib/media_query.ts";
import {popularFiles, popularProfessors, type List} from "../lib/popular_lists.tsx";

const COUNT = 5;
// Kept until the site is closed, so coming back to the search shows them right away.
const loaded = new Map<string, List>();

// What to open when there's nothing to type yet: popular professors, or the files others download.
export default function SearchSuggestions({type}: { type: "professor" | "course" }) {
    // On a wide screen they're already beside the page.
    const isBeside = useMediaQuery("(min-width: 1301px)");
    const university = useChosenUniversity().name;
    const key = type === "course" ? type : university;
    // Another university's stay until the new ones are here, so the page keeps its height.
    const [list, setList] = useState(() => loaded.get(key));

    useEffect(() => {
        if (isBeside) return;

        let active = true;
        (async () => {
            const next = loaded.get(key) ?? await (type === "course" ? popularFiles(COUNT) : popularProfessors(university));
            // None can also mean the connection failed, so that is asked again next time.
            if (next.items.length > 0) loaded.set(key, next);
            if (active) setList(next);
        })();
        return () => {
            active = false;
        };
    }, [isBeside, key, type, university]);

    if (isBeside || list?.items.length === 0) return null;

    return (
        <section className={styles.suggestions} aria-busy={!list}>
            <h2>{list?.title ?? <Skeleton width={150}/>}</h2>
            <div className={styles.items} key={list?.title}>
                {list?.items.map(({to, name, detail, value}) => (
                    <Link key={to} className={styles.item} viewTransition to={to} state={{heading: name}}>
                        <span className={styles.value}>{value}</span>
                        <span className={styles.text}>
                            <strong>{name}</strong>
                            <span>{detail}</span>
                        </span>
                    </Link>
                ))}
                {/* A shorter list keeps the room of a full one, so what's below doesn't jump up when it loads. */}
                {Array.from({length: COUNT - (list?.items.length ?? 0)}, (_, index) => (
                    <div key={index} className={`${styles.item} ${list ? styles.empty : ""}`} aria-hidden="true">
                        <span className={styles.value}/>
                        <span className={styles.text}>
                            <strong><Skeleton width={100 + index * 37 % 50}/></strong>
                            <span><Skeleton width={80}/></span>
                        </span>
                    </div>
                ))}
            </div>
        </section>
    );
}
