import styles from "../../styles/components/global/modal.module.scss";
import {useState} from "react";
import {useToast} from "../../context/toast.ts";
import Dropdown from "../dropdown.tsx";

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
    const [details, setDetails] = useState("");
    const [sending, setSending] = useState(false);
    const toast = useToast();

    const categoryOptions = props.categories.map((name) => ({value: name, name}));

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
                    <Dropdown label="Category" labelClassName={styles.fieldLabel} placeholder="Select a category"
                              options={categoryOptions} value={category} onChange={setCategory} align="fill"
                              buttonClassName={styles.dropdownButton}>
                        {(button, list) => <div className={`${styles.formField} ${styles.categoryField}`}>{button}{list}</div>}
                    </Dropdown>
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
