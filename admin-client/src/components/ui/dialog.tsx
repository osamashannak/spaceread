import {type ReactNode, useEffect, useRef} from "react";
import styles from "./dialog.module.scss";

/** A window over the page. The browser keeps the focus inside it and closes it with Escape. */
export function Dialog({title, children, actions, onClose}: { title: string; children: ReactNode; actions?: ReactNode; onClose: () => void }) {
    const ref = useRef<HTMLDialogElement>(null);
    useEffect(() => {
        const dialog = ref.current;
        dialog?.showModal();
        return () => dialog?.close();
    }, []);

    return (
        <dialog
            aria-label={title}
            className={styles.dialog}
            ref={ref}
            onCancel={event => {
                event.preventDefault();
                onClose();
            }}
            onMouseDown={event => event.target === ref.current && onClose()}
        >
            <div className={styles.content}>
                <h2>{title}</h2>
                {children}
                {actions && <div className={styles.actions}>{actions}</div>}
            </div>
        </dialog>
    );
}

/** Page shortcuts must not work while a dialog or the details panel covers the page. */
export function isCovered() {
    return document.querySelector("dialog[open], [data-details-panel]") !== null;
}

export function isTyping(target: EventTarget | null) {
    return target instanceof HTMLElement && (target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName));
}

/** Whether Enter or Space should press the focused control rather than work as a shortcut. */
export function isControl(target: EventTarget | null) {
    return target instanceof Element && Boolean(target.closest("button, a, video, audio, summary"));
}
