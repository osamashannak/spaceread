import {useEffect, useId, useState} from "react";
import Skeleton from "react-loading-skeleton";
import {Link} from "react-router-dom";
import styles from "../styles/components/subject_cards.module.scss";
import {getSubjects, type Subject} from "../lib/subjects.ts";
import {pluralize} from "../utils.tsx";
import ChevronIcon from "./chevron_icon.tsx";
import SubjectIcon from "./subject_icon.tsx";

// Kept until the site is closed, so coming back to the search shows them right away.
let loaded: Subject[] | undefined;

const ROWS_SHOWN = 3;

function Card({subject: {name, icon, courses}}: { subject: Subject }) {
    const [isOpen, setIsOpen] = useState(false);
    const listId = useId();
    const heading = (
        <>
            <span className={styles.tile}><SubjectIcon name={icon}/></span>
            <span className={styles.name}>
                {name}
                <small>{courses.length} {pluralize(courses.length, "course")}</small>
            </span>
        </>
    );

    return (
        <section className={styles.card} data-open={isOpen || undefined}>
            <h3>
                {courses.length > ROWS_SHOWN ? (
                    <button type="button" className={styles.heading} aria-expanded={isOpen} aria-controls={listId}
                            onClick={() => setIsOpen(!isOpen)}>
                        {heading}
                        <ChevronIcon/>
                    </button>
                ) : <span className={styles.heading}>{heading}</span>}
            </h3>
            <ul id={listId}>
                {(isOpen ? courses : courses.slice(0, ROWS_SHOWN)).map((course) => (
                    <li key={course.tag}>
                        <Link viewTransition to={`/course/${course.tag}`} state={{heading: course.name}}>
                            <span className={styles.name}>{course.name}</span>
                            <span className={styles.code}>{course.tag}</span>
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

// Where to look without a course in mind.
export default function SubjectCards() {
    const [subjects, setSubjects] = useState(loaded);
    // On a phone, a few come first.
    const [showAll, setShowAll] = useState(false);

    useEffect(() => {
        if (loaded) return;

        let active = true;
        (async () => {
            const list = await getSubjects();
            // None can also mean the connection failed, so that is asked again next time.
            if (list.length > 0) loaded = list;
            if (active) setSubjects(list);
        })();
        return () => {
            active = false;
        };
    }, []);

    if (subjects?.length === 0) return null;

    return (
        <section className={styles.directory} aria-busy={!subjects}>
            <h2>Browse by subject</h2>
            <div className={styles.cards} data-all={showAll || undefined}>
                {subjects
                    ? subjects.map((subject) => <Card key={subject.name} subject={subject}/>)
                    : Array.from({length: 4}, (_, index) => <PlaceholderCard key={index}/>)}
            </div>
            {subjects && subjects.length > 4 && !showAll && (
                <button type="button" className={styles.more} onClick={() => setShowAll(true)}>
                    Show all {subjects.length} subjects
                </button>
            )}
        </section>
    );
}
