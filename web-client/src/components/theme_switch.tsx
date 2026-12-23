import styles from "../styles/components/global/theme_switch.module.scss";
import {toggleTheme, useTheme} from "../lib/theme.ts";

// A row in the phone menu.
export function DarkModeRow() {
    const isDark = useTheme() === "dark";

    return (
        <button type="button" role="switch" aria-checked={isDark} className={styles.row} onClick={toggleTheme}>
            Dark mode
            <span className={styles.track} aria-hidden="true"/>
        </button>
    );
}

// A small icon in the desktop sidebar.
export function DarkModeButton() {
    const isDark = useTheme() === "dark";
    const label = isDark ? "Switch to light mode" : "Switch to dark mode";

    return (
        <button type="button" className={styles.icon} aria-label={label} title={label} onClick={toggleTheme}>
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"
                 strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                {isDark
                    ? <><circle cx="12" cy="12" r="4.2"/><path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4"/></>
                    : <path d="M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5"/>}
            </svg>
        </button>
    );
}
