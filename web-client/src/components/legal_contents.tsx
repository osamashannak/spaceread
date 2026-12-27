import {useEffect, useRef, useState} from "react";
import {Link, useLocation} from "react-router-dom";
import ChevronIcon from "./chevron_icon.tsx";
import type {LegalSection} from "../lib/legal_document.ts";
import styles from "../styles/components/legal_contents.module.scss";

// How far down the screen a section's title has to be before the section counts as the one being read.
const READING_LINE = 120;

function useCurrentSection(sections: LegalSection[]) {
    const {hash} = useLocation();
    const [current, setCurrent] = useState(sections[0].number);

    useEffect(() => {
        const top = (number: string) => document.getElementById(number)?.getBoundingClientRect().top ?? Infinity;

        const update = () => {
            const isAtEnd = window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 2;
            if (isAtEnd && window.scrollY > 0) {
                // The last sections are too short to reach the line, so go by the link that was followed.
                const linked = sections.find(({number}) => hash === `#${number}` && top(number) >= 0);
                setCurrent((linked ?? sections[sections.length - 1]).number);
                return;
            }

            const started = sections.filter(({number}) => top(number) <= READING_LINE);
            setCurrent((started[started.length - 1] ?? sections[0]).number);
        };

        update();
        window.addEventListener("scroll", update, {passive: true});
        window.addEventListener("resize", update);
        return () => {
            window.removeEventListener("scroll", update);
            window.removeEventListener("resize", update);
        };
    }, [sections, hash]);

    return current;
}

function SectionLinks({sections, current, onSelect}: { sections: LegalSection[], current?: string, onSelect?: () => void }) {
    const {hash} = useLocation();

    return (
        <ol>
            {sections.map(({number, title}) => (
                <li key={number}>
                    <Link
                        to={`#${number}`}
                        aria-current={number === current ? "location" : undefined}
                        onClick={() => {
                            onSelect?.();
                            if (hash === `#${number}`) {
                                document.getElementById(number)?.scrollIntoView();
                            }
                        }}
                    >
                        <span className={styles.number}>{number}</span>
                        <span>{title}</span>
                    </Link>
                </li>
            ))}
        </ol>
    );
}

/** Beside the document, and marks the section that is being read. */
export function LegalContentsBeside({sections}: { sections: LegalSection[] }) {
    const current = useCurrentSection(sections);

    return (
        <nav className={styles.beside} aria-labelledby="legal-contents-title">
            <h2 id="legal-contents-title">On this page</h2>
            <SectionLinks sections={sections} current={current}/>
        </nav>
    );
}

/** Above the document, for screens without room beside it. */
export function LegalContentsAbove({sections}: { sections: LegalSection[] }) {
    const detailsRef = useRef<HTMLDetailsElement>(null);

    return (
        <details ref={detailsRef} className={styles.above}>
            <summary>
                On this page
                <ChevronIcon/>
            </summary>
            <nav aria-label="On this page">
                <SectionLinks sections={sections} onSelect={() => {
                    if (detailsRef.current) detailsRef.current.open = false;
                }}/>
            </nav>
        </details>
    );
}
