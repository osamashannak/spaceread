import type {ReactNode} from "react";
import {formatNumber, timeAgo} from "@/lib/format";
import styles from "./details_panel.module.scss";

export {styles as detailsStyles};

export function Section({title, total, children}: { title: string; total?: number; children: ReactNode }) {
    return (
        <section className={styles.section}>
            <h3>{title}{total !== undefined && <span>{formatNumber(total)}</span>}</h3>
            {children}
        </section>
    );
}

/** One line in a list, which opens something when onOpen is set. */
export function Row({title, badge, time, children, onOpen}: { title: ReactNode; badge?: ReactNode; time?: string; children?: ReactNode; onOpen?: () => void }) {
    const content = (
        <>
            <div><strong dir="auto">{title}</strong>{badge}{time && <time dateTime={time}>{timeAgo(time)}</time>}</div>
            {children}
        </>
    );
    return onOpen ? <button className={styles.row} type="button" onClick={onOpen}>{content}</button> : <div className={styles.row}>{content}</div>;
}
