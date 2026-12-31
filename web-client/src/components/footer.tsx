import styles from "../styles/components/global/footer.module.scss";
import {useLocation} from "react-router-dom";
import {useEffect, useRef} from "react";
import FooterInfo from "./footer_info.tsx";
import SmallPrint from "./small_print.tsx";
import {LegalContentsBeside} from "./legal_contents.tsx";
import {legalDocumentAt} from "../lib/legal_documents.ts";


// What goes with a page, beside it or at its end. At its end, the menu has the small print, and on phones the Instagram
// link too.
export default function Footer({beside = false, onPhone = false}: { beside?: boolean, onPhone?: boolean }) {
    const ref = useRef<HTMLElement>(null);
    const {pathname} = useLocation();
    const legalDocument = legalDocumentAt(pathname);

    // It can be taller than the screen. Knowing its height lets it scroll along until its end shows, and then stay.
    useEffect(() => {
        const footer = ref.current;
        if (!footer || typeof ResizeObserver === "undefined") return;

        const observer = new ResizeObserver(() => footer.style.setProperty("--footer-height", `${footer.offsetHeight}px`));
        observer.observe(footer);
        return () => observer.disconnect();
    }, []);

    return (
        <footer ref={ref}>
            {/* Nothing else belongs next to a legal document. */}
            {legalDocument ? <LegalContentsBeside key={legalDocument.title} sections={legalDocument.sections}/> : <>
                {!onPhone && <a href="https://instagram.com/uaeu.space" className={styles.follow} target="_blank" rel="noreferrer">
                    <span className={`${styles.tile} ${styles.followTile}`}>
                        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
                            <rect x="3" y="3" width="18" height="18" rx="5"/>
                            <circle cx="12" cy="12" r="4"/>
                            <path strokeLinecap="round" strokeWidth="2.2" d="M17.5 6.5h.01"/>
                        </svg>
                    </span>
                    <span className={styles.itemName}>
                        <strong>Follow us on Instagram</strong>
                        uaeu.space
                    </span>
                </a>}
                <FooterInfo/>
            </>}
            {/* New on every page, so it comes in with the lists above it instead of sliding to its new place. */}
            {beside && <section key={pathname} className={styles.footerEnd}><SmallPrint/></section>}
        </footer>
    );
}
