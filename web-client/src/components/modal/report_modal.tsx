import styles from "../../styles/components/global/modal.module.scss";
import {useEffect, useRef, useState} from "react";
import {useToast} from "../provider/toast.tsx";

type ReportModalProps = {
    title: string;
    description: string;
    categories: string[];
    maxDetailsLength?: number;
    /** Resolves to an error message, or undefined when the report was sent. */
    onReport: (category: string, details: string) => Promise<string | undefined>;
    onClose: () => void;
};

export default function ReportModal(props: ReportModalProps) {

    const [category, setCategory] = useState("");
    const [categoryOpen, setCategoryOpen] = useState(false);
    const [details, setDetails] = useState("");
    const [sending, setSending] = useState(false);
    const dropdownRef = useRef<HTMLDivElement>(null);
    const toast = useToast();

    useEffect(() => {
        function closeOnOutsideClick(event: MouseEvent) {
            if (!dropdownRef.current?.contains(event.target as Node)) {
                setCategoryOpen(false);
            }
        }

        document.addEventListener("mousedown", closeOnOutsideClick);
        return () => document.removeEventListener("mousedown", closeOnOutsideClick);
    }, []);

    async function submitReport() {
        if (!category) {
            toast.error("Select a report category.");
            return;
        }

        setSending(true);
        const error = await props.onReport(category, details.trim());
        setSending(false);
        if (error) {
            toast.error(error);
            return;
        }

        props.onClose();
        toast.success("Report submitted.");
    }

    return (
        <div className={styles.background}>
            <div className={`${styles.modalBody} ${styles.reportModal}`}>
                <button aria-label="Close report modal" className={styles.reportCloseButton} type="button" onClick={props.onClose}>
                    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24">
                        <rect width="24" height="24" fill="none"/>
                        <path fill="currentColor"
                              d="M6.4 19L5 17.6l5.6-5.6L5 6.4L6.4 5l5.6 5.6L17.6 5L19 6.4L13.4 12l5.6 5.6l-1.4 1.4l-5.6-5.6z"/>
                    </svg>
                </button>
                <div className={styles.reportHeader}>
                    <div className={styles.title}>
                        {props.title}
                    </div>
                    <div className={styles.reportText}>
                        {props.description}
                    </div>
                </div>
                <div className={styles.reportForm}>
                    <div className={styles.formField}>
                        <label className={styles.fieldLabel} htmlFor="report-category">Category</label>
                        <div
                            className={styles.categoryDropdown}
                            ref={dropdownRef}
                            onKeyDown={event => {
                                if (event.key === "Escape") {
                                    setCategoryOpen(false);
                                }
                            }}
                        >
                            <button
                                aria-expanded={categoryOpen}
                                aria-haspopup="listbox"
                                className={`${styles.dropdownButton} ${!category ? styles.dropdownPlaceholder : ""}`}
                                id="report-category"
                                type="button"
                                onClick={() => setCategoryOpen(open => !open)}
                            >
                                <span>{category || "Select a category"}</span>
                                <svg aria-hidden="true" viewBox="0 0 20 20">
                                    <path d="M5 7.5L10 12.5L15 7.5" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="2"/>
                                </svg>
                            </button>
                            {categoryOpen && (
                                <div aria-labelledby="report-category" className={styles.dropdownMenu} role="listbox">
                                    {props.categories.map(option => (
                                        <button
                                            aria-selected={category === option}
                                            className={`${styles.dropdownOption} ${category === option ? styles.dropdownOptionSelected : ""}`}
                                            key={option}
                                            role="option"
                                            type="button"
                                            onClick={() => {
                                                setCategory(option);
                                                setCategoryOpen(false);
                                            }}
                                        >
                                            {option}
                                        </button>
                                    ))}
                                </div>
                            )}
                        </div>
                    </div>
                    <div className={styles.formField}>
                        <div className={styles.fieldLabelRow}>
                            <label className={styles.fieldLabel} htmlFor="report-details">Details</label>
                            <span>Optional</span>
                        </div>
                        <textarea
                            className={styles.textArea}
                            id="report-details"
                            maxLength={props.maxDetailsLength}
                            placeholder="Add context for moderators."
                            value={details}
                            onChange={event => setDetails(event.target.value)}
                        />
                    </div>
                </div>
                <div className={`${styles.modalButtons} ${styles.reportActions}`}>
                    <button className={`${styles.buttonOk} ${styles.secondaryButton}`} type="button" onClick={props.onClose}>Cancel</button>
                    <button className={`${styles.buttonOk} ${styles.primaryButton}`} disabled={sending} type="button" onClick={submitReport}>Report
                    </button>
                </div>
            </div>
        </div>
    )

}
