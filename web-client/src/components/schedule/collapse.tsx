import {useRef, type ReactNode} from "react";
import styles from "../../styles/components/schedule/collapse.module.scss";

/** Opens and closes smoothly, so what's below glides instead of jumping. */
export default function Collapse({open, children}: {open: boolean; children: ReactNode}) {
    // What it had stays visible while it closes.
    const content = useRef(children);
    if (open) {
        content.current = children;
    }
    return <div className={styles.collapse} data-open={open}><div>{content.current}</div></div>;
}
