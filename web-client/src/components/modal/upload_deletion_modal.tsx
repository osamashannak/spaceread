import {useState} from "react";
import {deleteUpload} from "../../api/uploads.ts";
import {useToast} from "../../context/toast.ts";
import styles from "../../styles/components/global/modal.module.scss";
import type {Upload} from "../../typed/upload.ts";

export default function UploadDeletionModal({upload, onDeleted, onClose}: {
    upload: Upload,
    onDeleted: () => void,
    onClose: () => void,
}) {
    const toast = useToast();
    const [deleting, setDeleting] = useState(false);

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
            <div className={styles.modalBody} role="dialog" aria-modal="true" aria-labelledby="delete-upload-title">
                <span id="delete-upload-title" className={styles.title}>Delete this file?</span>
                <div className={styles.text}>
                    <span dir="auto" className={styles.fileName}>{upload.name}</span>
                    {upload.status === "public"
                        ? ` will be removed from ${upload.course_tag} for everyone. You can't undo this.`
                        : " will be deleted. You can't undo this."}
                </div>
                <div className={styles.modalButtons}>
                    <button type="button" className={styles.buttonRed} disabled={deleting} onClick={confirm}>
                        {deleting ? "Deleting" : "Delete"}
                    </button>
                    <button type="button" className={styles.buttonOk} disabled={deleting} onClick={onClose}>Cancel</button>
                </div>
            </div>
        </div>
    );
}
