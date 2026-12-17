import styles from "../styles/components/global/page_title.module.scss";

// Title bar for top-level pages. On desktop it matches the detail pages' "← Professor"
// bar (fixed, blurred); on mobile it sits in the page under the shared top bar.
export default function PageTitle(props: { text: string }) {
    return (
        <div className={styles.top}>
            <h1 className={styles.topText}>{props.text}</h1>
        </div>
    );
}
