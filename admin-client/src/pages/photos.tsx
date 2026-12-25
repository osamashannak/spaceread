import {useState} from "react";
import {Trash2} from "lucide-react";
import {DetailsLink} from "@/components/details/details_context";
import {Badge} from "@/components/ui/badge";
import {Button} from "@/components/ui/button";
import {Dialog} from "@/components/ui/dialog";
import {Empty, ErrorNotice, FilterTabs, ListState, LoadMore, Page, Spinner} from "@/components/ui/page";
import {useToast} from "@/components/ui/toast";
import {ZoomImage} from "@/components/ui/zoom_image";
import {type AdminReviewAttachmentSummary, deleteAdminReviewPhotos, listAdminReviewPhotos, setReviewAttachmentVisibility} from "@/lib/admin_api";
import {announce, useChanges} from "@/lib/changes";
import {count, errorMessage, timeAgo} from "@/lib/format";
import {useList} from "@/lib/use_list";
import {useUrlParam} from "@/lib/url_state";
import {cn} from "@/lib/utils";
import listStyles from "@/components/ui/list.module.scss";
import styles from "./photos.module.scss";

type Photo = AdminReviewAttachmentSummary;
type Show = "" | "visible" | "hidden" | "uploads";
const tabs = [{value: "", label: "On reviews"}, {value: "visible", label: "Public"}, {value: "hidden", label: "Hidden"}, {value: "uploads", label: "All uploads"}] as const;

export function PhotosPage() {
    const [show, setShow] = useUrlParam("visible");
    const tab = show as Show;
    const list = useList<Photo>(tab, async (offset, signal) => {
        const which = tab === "uploads" ? {all_uploads: true} : {visible: tab || "any"} as const;
        const page = await listAdminReviewPhotos({...which, limit: 48, offset}, signal);
        return {items: page.attachments, hasMore: page.has_more};
    }, photo => photo.id);
    const [selected, setSelected] = useState<Set<string>>(new Set());
    const [deleting, setDeleting] = useState<Photo[]>([]);
    const deletable = list.items.filter(photo => !photo.review_id);
    const chosen = deletable.filter(photo => selected.has(photo.id));

    function select(id: string, on: boolean) {
        setSelected(current => {
            const next = new Set(current);
            if (on) next.add(id);
            else next.delete(id);
            return next;
        });
    }

    useChanges(change => {
        if (change.kind !== "review" || !change.review.attachment) return;
        const {id, visible: shown, reviewed} = change.review.attachment;
        list.setItems(current => current.map(item => item.id === id ? {...item, visible: shown, reviewed} : item));
    });

    return (
        <Page title="Photos">
            <FilterTabs label="Show" tabs={tabs} value={tab} onValue={value => {
                setSelected(new Set());
                setShow(value);
            }}/>
            <ListState empty={<Empty title="No photos found"/>} list={list} shape="photos"/>
            {deletable.length > 0 && (
                <div className={styles.toolbar}>
                    <label>
                        <input
                            checked={chosen.length === deletable.length}
                            className={listStyles.checkbox}
                            type="checkbox"
                            onChange={event => setSelected(new Set(event.target.checked ? deletable.map(photo => photo.id) : []))}
                        />
                        Select all that aren’t on a review
                    </label>
                </div>
            )}
            <ul className={styles.grid}>
                {list.items.map(photo => (
                    <PhotoCard key={photo.id} photo={photo} selected={selected.has(photo.id)} onDelete={() => setDeleting([photo])} onSelect={on => select(photo.id, on)}/>
                ))}
            </ul>
            {list.items.length > 0 && list.error && <ErrorNotice>{list.error}</ErrorNotice>}
            {list.hasMore && <LoadMore loading={list.loadingMore} onClick={list.loadMore}/>}
            {chosen.length > 0 && (
                <div className={listStyles.bar}>
                    <strong>{count(chosen.length, "photo")} selected</strong>
                    <Button type="button" variant="ghost" onClick={() => setSelected(new Set())}>Clear</Button>
                    <Button type="button" variant="destructive" onClick={() => setDeleting(chosen)}><Trash2 size={16}/> Delete</Button>
                </div>
            )}
            {deleting.length > 0 && <DeleteDialog photos={deleting} onClose={() => setDeleting([])} onDeleted={list.remove} onKept={setDeleting} onOutdated={list.reload}/>}
        </Page>
    );
}

function PhotoCard({photo, selected, onSelect, onDelete}: { photo: Photo; selected: boolean; onSelect: (on: boolean) => void; onDelete: () => void }) {
    const toast = useToast();
    const [busy, setBusy] = useState(false);
    const [missing, setMissing] = useState(false);
    // Only these are shown to anyone, so only these can be hidden.
    const posted = photo.review_id && !photo.review_deleted;

    async function decide(shown: boolean) {
        setBusy(true);
        try {
            const {review} = await setReviewAttachmentVisibility(photo.id, {visible: shown, reason_code: shown ? undefined : "unsafe_or_explicit_media"});
            announce({kind: "review", review});
            toast(shown ? "Photo is public now" : "Photo hidden. The review is unchanged.", () => void decide(!shown));
        } catch (err) {
            toast(errorMessage(err));
        } finally {
            setBusy(false);
        }
    }

    return (
        <li data-selected={(selected && !photo.review_id) || undefined}>
            {!photo.review_id && (
                <label className={styles.select}>
                    <input aria-label={`Select the photo uploaded ${timeAgo(photo.created_at)}`} checked={selected} className={listStyles.checkbox} type="checkbox" onChange={event => onSelect(event.target.checked)}/>
                </label>
            )}
            {/* Some old uploads are no longer in storage. */}
            {missing ? <div className={cn(styles.photo, styles.missing)}>This photo couldn’t be loaded</div> : (
                <ZoomImage
                    alt={photo.review_id ? `Photo on a review of ${photo.professor_name}` : "Photo that is not on a review"}
                    className={cn(styles.photo, !photo.visible && styles.hidden)}
                    loading="lazy"
                    referrerPolicy="no-referrer"
                    src={photo.url}
                    onError={() => setMissing(true)}
                >
                    {!photo.visible && <span><Badge variant="danger">Hidden</Badge></span>}
                </ZoomImage>
            )}
            <div className={styles.caption}>
                {photo.review_id && <DetailsLink dir="auto" id={photo.review_id} type="review">{photo.professor_name}</DetailsLink>}
                {!posted && <p>{photo.review_id ? "Review deleted" : "Not on a review"}</p>}
                <p>{timeAgo(photo.created_at)}</p>
            </div>
            {posted && (
                <div className={styles.actions}>
                    <Button disabled={busy} size="sm" type="button" variant="outline" onClick={() => void decide(!photo.visible)}>{photo.visible ? "Hide photo" : "Make public"}</Button>
                </div>
            )}
            {!photo.review_id && (
                <div className={styles.actions}>
                    <Button size="sm" type="button" variant="outline" onClick={onDelete}><Trash2 size={15}/> Delete</Button>
                </div>
            )}
        </li>
    );
}

type DeleteDialogProps = {
    photos: Photo[];
    onClose: () => void;
    onDeleted: (ids: string[]) => void;
    /** Some files couldn't be deleted. The dialog stays open to try those again. */
    onKept: (photos: Photo[]) => void;
    /** Some were put on a review after the page was loaded. */
    onOutdated: () => void;
};

function DeleteDialog({photos, onClose, onDeleted, onKept, onOutdated}: DeleteDialogProps) {
    const toast = useToast();
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");
    const one = photos.length === 1;
    const recent = photos.filter(photo => Date.now() - Date.parse(photo.created_at) < 3_600_000).length;

    async function remove() {
        setBusy(true);
        setError("");
        try {
            const {deleted_ids: deleted, in_use_ids: inUse, failed_ids: failed} = await deleteAdminReviewPhotos(photos.map(photo => photo.id));
            onDeleted(deleted);
            if (failed.length > 0) {
                onKept(photos.filter(photo => failed.includes(photo.id)));
                setError(`${deleted.length > 0 ? `${count(deleted.length, "photo")} deleted, but ` : ""}${count(failed.length, "photo")} couldn’t be. Please try again.`);
                setBusy(false);
                return;
            }
            const kept = inUse.length > 0 && `${count(inUse.length, "photo")} kept, because ${inUse.length === 1 ? "it is" : "they are"} on a review now`;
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
            {recent > 0 && <p>{one ? "It was" : `${recent} of them ${recent === 1 ? "was" : "were"}`} uploaded less than an hour ago, so someone may still be writing a review with {recent === 1 ? "it" : "them"}.</p>}
            {error && <ErrorNotice>{error}</ErrorNotice>}
        </Dialog>
    );
}
