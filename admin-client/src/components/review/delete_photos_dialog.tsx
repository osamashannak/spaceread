import {useState} from "react";
import {Trash2} from "lucide-react";
import {Button} from "@/components/ui/button";
import {Dialog} from "@/components/ui/dialog";
import {ErrorNotice, Spinner} from "@/components/ui/page";
import {useToast} from "@/components/ui/toast";
import {deleteAdminReviewPhotos} from "@/lib/admin_api";
import {count, errorMessage} from "@/lib/format";

type Photo = { id: string; created_at: string; review_id?: string };

type DeletePhotosDialogProps<T extends Photo> = {
    photos: T[];
    onClose: () => void;
    onDeleted: (ids: string[]) => void;
    /** Some files couldn't be deleted. The dialog stays open to try those again. */
    onKept?: (photos: T[]) => void;
    /** Some were put on a review, or made public again, after the page was loaded. */
    onOutdated: () => void;
};

/** Deletes photos that nobody can see on the site, with their stored files. */
export function DeletePhotosDialog<T extends Photo>({photos, onClose, onDeleted, onKept, onOutdated}: DeletePhotosDialogProps<T>) {
    const toast = useToast();
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");
    const one = photos.length === 1;
    const recent = photos.filter(photo => !photo.review_id && Date.now() - Date.parse(photo.created_at) < 3_600_000).length;

    async function remove() {
        setBusy(true);
        setError("");
        try {
            const {deleted_ids: deleted, in_use_ids: inUse, failed_ids: failed} = await deleteAdminReviewPhotos(photos.map(photo => photo.id));
            onDeleted(deleted);
            if (failed.length > 0) {
                onKept?.(photos.filter(photo => failed.includes(photo.id)));
                setError(`${deleted.length > 0 ? `${count(deleted.length, "photo")} deleted, but ` : ""}${count(failed.length, "photo")} couldn’t be. Please try again.`);
                setBusy(false);
                return;
            }
            const kept = inUse.length > 0 && `${count(inUse.length, "photo")} kept, because ${inUse.length === 1 ? "it is" : "they are"} shown on a review now`;
            toast([deleted.length > 0 && `${count(deleted.length, "photo")} deleted`, kept].filter(Boolean).join(". "));
            onClose();
            if (kept) onOutdated();
        } catch (err) {
            setError(errorMessage(err));
            setBusy(false);
        }
    }

    return (
        <Dialog
            actions={(
                <>
                    <Button autoFocus disabled={busy} type="button" variant="ghost" onClick={onClose}>Cancel</Button>
                    <Button disabled={busy} type="button" variant="destructive" onClick={() => void remove()}>{busy ? <Spinner/> : <Trash2 size={16}/>} Delete{!one && ` ${photos.length}`}</Button>
                </>
            )}
            title={one ? "Delete this photo?" : `Delete ${count(photos.length, "photo")}?`}
            onClose={() => !busy && onClose()}
        >
            <p>{one ? "It" : "They"} will be removed from SpaceRead’s storage. This can’t be undone.</p>
            {photos.some(photo => photo.review_id) && <p>The review stays, without its photo.</p>}
            {recent > 0 && <p>{one ? "It was" : `${recent} of them ${recent === 1 ? "was" : "were"}`} uploaded less than an hour ago, so someone may still be writing a review with {recent === 1 ? "it" : "them"}.</p>}
            {error && <ErrorNotice>{error}</ErrorNotice>}
        </Dialog>
    );
}
