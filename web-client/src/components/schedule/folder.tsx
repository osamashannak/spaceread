import {useState, type ReactNode} from "react";
import styles from "../../styles/pages/schedule_maker.module.scss";
import Collapse from "./collapse.tsx";
import Icon from "./icon.tsx";

/** Keeps a long list out of sight until it's asked for. */
export default function Folder({title, startOpen = false, children}: {title: string; startOpen?: boolean; children: ReactNode}) {
    const [open, setOpen] = useState(startOpen);

    return (
        <section className={styles.folder}>
            <h3><button type="button" aria-expanded={open} onClick={() => setOpen(!open)}>{title}<Icon name="down"/></button></h3>
            <Collapse open={open}>{children}</Collapse>
        </section>
    );
}
