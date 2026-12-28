import dayjs from "dayjs";
import relativeTime from "dayjs/plugin/relativeTime";
import {useEffect, useState} from "react";
import {deleteUpload} from "../../api/uploads.ts";
import {useToast} from "../../context/toast.ts";
import styles from "../../styles/components/global/modal.module.scss";
import type {Upload} from "../../typed/upload.ts";
import {formatBytes, getIconFromMIME} from "../../utils.ts";

dayjs.extend(relativeTime);

export default function UploadDeletionModal({upload, onDeleted, onClose}: {
    upload: Upload,
    onDeleted: () => void,
    onClose: () => void,
}) {
    const toast = useToast();
    const [deleting, setDeleting] = useState(false);

    useEffect(() => {
        if (deleting) return;

        const closeOnEscape = (event: KeyboardEvent) => {
            if (event.key === "Escape") onClose();
        };
        document.addEventListener("keydown", closeOnEscape);
        return () => document.removeEventListener("keydown", closeOnEscape);
    }, [deleting, onClose]);

    async function confirm() {
        setDeleting(true);
        const result = await deleteUpload(upload.id);

        // It may already be gone, deleted in another tab.
        if (result.ok || result.status === 404) {
            onDeleted();
            onClose();
            toast.success("File deleted.");
            return;
        }

        setDeleting(false);
        toast.error(result.message);
    }

    return (
        <div className={styles.background}>
            <div className={`${styles.modalBody} ${styles.reportModal}`} role="dialog" aria-modal="true"
                 aria-labelledby="delete-upload-title" aria-describedby="delete-upload-text">
                <h2 id="delete-upload-title" className={styles.deleteTitle}>Delete this file?</h2>
                <div className={styles.fileCard}>
                    <span>{getIconFromMIME(upload.type)}</span>
                    <div>
                        <strong dir="auto">{upload.name}</strong>
                        {upload.course_tag} · {formatBytes(upload.size)} · {dayjs(upload.created_at).fromNow()}
                    </div>
                </div>
                <p id="delete-upload-text" className={styles.reportText}>
                    {upload.status === "public"
                        ? `It will be removed from ${upload.course_tag} for everyone. You can't undo this.`
                        : "It will be deleted. You can't undo this."}
                </p>
                <div className={`${styles.modalButtons} ${styles.reportActions}`}>
                    <button type="button" className={`${styles.buttonOk} ${styles.secondaryButton}`} autoFocus disabled={deleting}
                            onClick={onClose}>Cancel</button>
                    <button type="button" className={`${styles.buttonOk} ${styles.dangerButton}`} disabled={deleting}
                            onClick={confirm}>{deleting ? "Deleting" : "Delete"}</button>
                </div>
            </div>
        </div>
    );
}
