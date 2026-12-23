import {useEffect, useId, useRef, type ReactNode} from "react";
import Icon from "./icon.tsx";
import styles from "../../styles/components/schedule/sheet.module.scss";

type SheetProps = {
    title: string;
    /** Leaves out the title and the close button, for content that starts with its own. */
    bare?: boolean;
    subtitle?: string;
    className?: string;
    /** The course's color, when it's about one. */
    color?: number;
    /** Plays the way out. The owner removes it once that's done. */
    closing: boolean;
    onClose: () => void;
    children: ReactNode;
};

/** Slides up from the bottom on phones, and opens in the middle on larger screens. */
export default function Sheet({title, bare, subtitle, className = "", color, closing, onClose, children}: SheetProps) {
    const ref = useRef<HTMLDialogElement>(null);
    const titleId = useId();

    useEffect(() => {
        const dialog = ref.current;
        const opener = document.activeElement;
        if (typeof dialog?.showModal === "function") {
            dialog.showModal();
        } else {
            dialog?.setAttribute("open", "");
        }
        return () => {
            dialog?.close?.();
            // Back to where the student was, which is usually what opened it.
            if (opener instanceof HTMLElement && opener.isConnected) {
                opener.focus({preventScroll: true});
            }
        };
    }, []);

    return (
        <dialog ref={ref} className={`${styles.sheet} ${className}`} data-color={color} data-closing={closing} aria-label={bare ? title : undefined} aria-labelledby={bare ? undefined : titleId}
                onCancel={(event) => {
                    event.preventDefault();
                    onClose();
                }}
                // Only the backdrop is outside of the content.
                onClick={(event) => event.target === event.currentTarget && onClose()}>
            <div className={styles.content}>
                {!bare && (
                    <div className={styles.header}>
                        <div>
                            <h2 id={titleId}>{title}</h2>
                            {subtitle && <p>{subtitle}</p>}
                        </div>
                        <button type="button" className={styles.close} aria-label="Close" onClick={onClose}><Icon name="close" size={18}/></button>
                    </div>
                )}
                {children}
            </div>
        </dialog>
    );
}
