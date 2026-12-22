import {useEffect, useId, useRef, type ReactNode} from "react";
import styles from "../../styles/components/schedule/sheet.module.scss";

type SheetProps = {
    title: string;
    className?: string;
    /** The course's color, when it's about one. */
    color?: number;
    onClose: () => void;
    children: ReactNode;
};

/** Slides up from the bottom on phones, and opens in the middle on larger screens. */
export default function Sheet({title, className = "", color, onClose, children}: SheetProps) {
    const ref = useRef<HTMLDialogElement>(null);
    const titleId = useId();

    useEffect(() => {
        const dialog = ref.current;
        if (typeof dialog?.showModal === "function") {
            dialog.showModal();
        } else {
            dialog?.setAttribute("open", "");
        }
        return () => dialog?.close?.();
    }, []);

    return (
        <dialog ref={ref} className={`${styles.sheet} ${className}`} data-color={color} aria-labelledby={titleId}
                onCancel={(event) => {
                    event.preventDefault();
                    onClose();
                }}
                // Only the backdrop is outside of the content.
                onClick={(event) => event.target === event.currentTarget && onClose()}>
            <div className={styles.content}>
                <div className={styles.header}>
                    <h2 id={titleId}>{title}</h2>
                    <button type="button" className={styles.close} aria-label="Close" onClick={onClose}>✕</button>
                </div>
                {children}
            </div>
        </dialog>
    );
}
