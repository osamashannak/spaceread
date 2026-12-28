// The notifications page has the same panel for its own errors.
import styles from "../styles/pages/notifications.module.scss";

/** Stands in for a page that couldn't be loaded, which is not the same as a page that doesn't exist. */
export default function LoadError(props: { title: string; onRetry: () => void }) {
    return (
        <section className={`${styles.statusPanel} ${styles.errorPanel}`} role="alert">
            <span className={styles.statusIllustration} aria-hidden={true}>
                <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" aria-hidden={true}>
                    <path fill="currentColor"
                          d="M11.13 3.52 2.18 19a1.5 1.5 0 0 0 1.3 2.25h17.04a1.5 1.5 0 0 0 1.3-2.25L12.87 3.52a1 1 0 0 0-1.74 0ZM11 9h2v5h-2V9Zm1 8.75a1.25 1.25 0 1 1 0-2.5 1.25 1.25 0 0 1 0 2.5Z"/>
                </svg>
            </span>
            <h2>{props.title}</h2>
            <p>Something went wrong. Check your connection and try again.</p>
            <div className={styles.statusAction}>
                <button type="button" onClick={props.onRetry}>Try again</button>
            </div>
        </section>
    );
}
