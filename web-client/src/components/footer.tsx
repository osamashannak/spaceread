import styles from "../styles/components/global/footer.module.scss";
import {Link, useLocation} from "react-router-dom";
import {useEffect, useRef} from "react";
import FooterInfo from "./footer_info.tsx";


export default function Footer() {
    const ref = useRef<HTMLElement>(null);
    const {pathname} = useLocation();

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
            <a href="https://instagram.com/uaeu.space" className={styles.follow} target="_blank" rel="noreferrer">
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
            </a>
            <FooterInfo/>
            {/* New on every page, so it comes in with the lists above it instead of sliding to its new place. */}
            <section key={pathname} className={styles.footerEnd}>
                <p>© {new Date().getFullYear()} SpaceRead · Not affiliated with any university</p>
                <ul>
                    <li><Link to="/terms-of-service">Terms</Link></li>
                    <li><Link to="/privacy">Privacy</Link></li>
                    <li><a href="https://github.com/Am4nso/uaeu-space" rel="noreferrer" target="_blank">Source code</a></li>
                    <li><a href="https://github.com/jdecked/twemoji" rel="noreferrer" target="_blank">Emojis by Twemoji</a></li>
                </ul>
            </section>
        </footer>
    );
}
