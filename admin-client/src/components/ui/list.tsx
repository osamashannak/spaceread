import type {MouseEvent, ReactNode} from "react";
import {timeAgo} from "@/lib/format";
import styles from "./list.module.scss";

export {styles as listStyles};

/** A row that opens when any part of it is clicked. The title is the button, for keyboards and screen readers. */
export function ListItem({title, badges, time, before, selected, children, onOpen}: {
    title: ReactNode;
    badges?: ReactNode;
    time?: string;
    before?: ReactNode;
    selected?: boolean;
    children?: ReactNode;
    onOpen: () => void;
}) {
    return (
        <li className={styles.item} data-selected={selected || undefined}>
            {before}
            <div className={styles.main} onClick={event => openRow(event, onOpen)}>
                <div className={styles.head}>
                    <button className={styles.title} dir="auto" type="button">{title}</button>
                    {badges}
                    {time && <time dateTime={time}>{timeAgo(time)}</time>}
                </div>
                {children}
            </div>
        </li>
    );
}

/** Opens a row, unless a link in it was clicked or its text is being selected. */
export function openRow(event: MouseEvent, onOpen: () => void) {
    if (event.target instanceof Element && event.target.closest("a")) return;
    if (window.getSelection()?.toString()) return;
    onOpen();
}
