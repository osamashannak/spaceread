import {useEffect, useRef, useState} from "react";
import {flushSync} from "react-dom";
import {useSearchParams} from "react-router-dom";
import {GuidelineScene, type GuidelineSceneName} from "../../components/guideline_scene.tsx";
import LegalInlineText from "../../components/legal_inline_text.tsx";
import PageMetadata from "../../components/page_metadata.tsx";
import styles from "../../styles/pages/guidelines.module.scss";
import {communityGuidelines, type GuidelineLanguage, type GuidelineText, guidelines, pageText} from "./guidelines_text.ts";

const PICTURES: GuidelineSceneName[] = ["books", ...guidelines.map((guideline) => guideline.picture)];

const LANGUAGES: { language: GuidelineLanguage, code: string, name: string }[] = [
    {language: "english", code: "en", name: "English"},
    {language: "arabic", code: "ar", name: "العربية"}
];

function Rule({rule: {title, text, list, more}}: { rule: GuidelineText }) {
    return <>
        <h2>{title}</h2>
        <p>{text}</p>
        {list && <>
            <p>{list.label}</p>
            <ul>{list.items.map((item) => <li key={item}>{item}</li>)}</ul>
        </>}
        {more && <p><LegalInlineText text={more}/></p>}
    </>;
}

/** One picture stays beside the words, or above them on narrow screens, and changes with the rule being read. */
export default function Guidelines() {
    const [params] = useSearchParams();
    const [language, setLanguage] = useState<GuidelineLanguage>(() =>
        (params.get("lang") ?? navigator.language ?? "").startsWith("ar") ? "arabic" : "english");
    const [active, setActive] = useState(0);
    const [scrolled, setScrolled] = useState(false);
    const stage = useRef<HTMLDivElement>(null);
    const sections = useRef<HTMLDivElement>(null);
    const inArabic = language === "arabic";
    const {title, intro, scroll, smallPrint} = pageText[language];

    // Where on the screen people read: the middle of the part that the picture doesn't cover.
    const readingLine = () => {
        const picture = stage.current!.getBoundingClientRect();
        const above = picture.width >= sections.current!.clientWidth;
        return ((above ? picture.bottom : 0) + window.innerHeight) / 2;
    };

    useEffect(() => {
        const update = () => {
            const line = readingLine();
            const started = [...sections.current!.children].filter((section) => section.getBoundingClientRect().top <= line);
            setActive(Math.max(started.length - 1, 0));
            setScrolled(window.scrollY > 24);
        };
        update();
        window.addEventListener("scroll", update, {passive: true});
        window.addEventListener("resize", update);
        return () => {
            window.removeEventListener("scroll", update);
            window.removeEventListener("resize", update);
        };
    }, []);

    const changeLanguage = (next: GuidelineLanguage, code: string) => {
        if (next === language) return;

        const change = () => {
            // The two aren't equally long, so keep the reader at the same part of the same rule.
            const section = sections.current!.children[active];
            const line = readingLine();
            const before = section.getBoundingClientRect();
            const read = (line - before.top) / before.height;
            const atTop = window.scrollY === 0;
            flushSync(() => setLanguage(next));
            const after = section.getBoundingClientRect();
            if (!atTop) window.scrollBy({top: after.top + read * after.height - line, behavior: "instant"});
        };

        // Not a new page for the router, but a link that can be shared.
        window.history.replaceState(window.history.state, "", `?lang=${code}`);
        if (document.startViewTransition) document.startViewTransition(change);
        else change();
    };

    const scrollToRules = () => sections.current!.children[1].scrollIntoView({
        behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth"
    });

    // The rule being read moves by itself when the language changes. The others fade with the rest of the page.
    const words = (index: number) => index === active ? {viewTransitionName: "guideline-words"} : undefined;

    return (
        <article className={`${styles.page} ${inArabic ? styles.inArabic : ""}`} lang={inArabic ? "ar" : "en"} dir={inArabic ? "rtl" : "ltr"}>
            <PageMetadata title={`${title} · SpaceRead`} description={communityGuidelines.description} canonicalPath={communityGuidelines.path}/>
            <div className={styles.bar}>
                <div className={styles.languages} role="group" aria-label="Language / اللغة">
                    <span className={styles.thumb}/>
                    {LANGUAGES.map(({language: option, code, name}) => (
                        <button key={code} type="button" lang={code} aria-pressed={option === language} onClick={() => changeLanguage(option, code)}>{name}</button>
                    ))}
                </div>
            </div>
            <div className={styles.story}>
                <div ref={stage} className={`${styles.stage} ${scrolled ? "" : styles.opening}`}>
                    {PICTURES.map((name, index) => (
                        <div key={name} className={index === active ? styles.shown : undefined}><GuidelineScene name={name} playing={index === active}/></div>
                    ))}
                </div>
                <div ref={sections}>
                    <section className={styles.top} style={words(0)}>
                        <h1>{title}</h1>
                        <p>{intro}</p>
                    </section>
                    {guidelines.map((guideline, index) => (
                        <section key={guideline.picture} style={words(index + 1)}>
                            <Rule rule={guideline[language]}/>
                        </section>
                    ))}
                </div>
            </div>
            <button type="button" className={`${styles.scroll} ${scrolled ? styles.scrolled : ""}`} aria-label={scroll} onClick={scrollToRules}>
                <svg viewBox="0 0 44 40" fill="none" stroke="currentColor" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m5 4 17 14L39 4"/><path d="m5 21 17 14 17-14"/></svg>
            </button>
            <p className={styles.smallPrint}><LegalInlineText text={smallPrint}/></p>
        </article>
    );
}
