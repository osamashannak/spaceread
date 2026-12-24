import type {ReactNode} from "react";
import styles from "./key.module.scss";

/** The key that does the same thing as the button it is on. */
export function Key({children}: { children: ReactNode }) {
    return <kbd aria-hidden="true" className={styles.key}>{children}</kbd>;
}
