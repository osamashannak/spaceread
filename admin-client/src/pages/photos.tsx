import {useState} from "react";
import {Trash2} from "lucide-react";
import {DetailsLink} from "@/components/details/details_context";
import {Badge} from "@/components/ui/badge";
import {Button} from "@/components/ui/button";
import {Dialog} from "@/components/ui/dialog";
import {Empty, ErrorNotice, FilterTabs, ListState, LoadMore, Page, Spinner} from "@/components/ui/page";
import {useToast} from "@/components/ui/toast";
import {ZoomImage} from "@/components/ui/zoom_image";
import {type AdminReviewAttachmentSummary, deleteAdminReviewPhoto, listAdminReviewPhotos, setReviewAttachmentVisibility} from "@/lib/admin_api";
import {announce, useChanges} from "@/lib/changes";
import {errorMessage, timeAgo} from "@/lib/format";
import {useList} from "@/lib/use_list";
import {useUrlParam} from "@/lib/url_state";
import {cn} from "@/lib/utils";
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

    useChanges(change => {
        if (change.kind !== "review" || !change.review.attachment) return;
        const {id, visible: shown, reviewed} = change.review.attachment;
        list.setItems(current => current.map(item => item.id === id ? {...item, visible: shown, reviewed} : item));
    });

    return (
        <Page title="Photos">
            <FilterTabs label="Show" tabs={tabs} value={tab} onValue={value => setShow(value)}/>
            <ListState empty={<Empty title="No photos found"/>} list={list}/>
            <ul className={styles.grid}>{list.items.map(photo => <PhotoCard key={photo.id} photo={photo} onDeleted={() => list.remove([photo.id])}/>)}</ul>
            {list.items.length > 0 && list.error && <ErrorNotice>{list.error}</ErrorNotice>}
            {list.hasMore && <LoadMore loading={list.loadingMore} onClick={list.loadMore}/>}
        </Page>
    );
}

function PhotoCard({photo, onDeleted}: { photo: Photo; onDeleted: () => void }) {
    const toast = useToast();
    const [busy, setBusy] = useState(false);
    const [missing, setMissing] = useState(false);
    const [deleting, setDeleting] = useState(false);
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
        <li>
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
                    <Button size="sm" type="button" variant="outline" onClick={() => setDeleting(true)}><Trash2 size={15}/> Delete</Button>
                </div>
            )}
            {deleting && <DeleteDialog photo={photo} onClose={() => setDeleting(false)} onDeleted={onDeleted}/>}
        </li>
    );
}

function DeleteDialog({photo, onClose, onDeleted}: { photo: Photo; onClose: () => void; onDeleted: () => void }) {
    const toast = useToast();
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");
    const recent = Date.now() - Date.parse(photo.created_at) < 3_600_000;

    async function remove() {
        setBusy(true);
        setError("");
        try {
            await deleteAdminReviewPhoto(photo.id);
            toast("Photo deleted");
            onDeleted();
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
                    <Button disabled={busy} type="button" variant="destructive" onClick={() => void remove()}>{busy ? <Spinner/> : <Trash2 size={16}/>} Delete</Button>
                </>
            )}
            title="Delete this photo?"
            onClose={() => !busy && onClose()}
        >
            <p>It will be removed from SpaceRead’s storage. This can’t be undone.</p>
            {recent && <p>It was uploaded less than an hour ago, so someone may still be writing a review with it.</p>}
            {error && <ErrorNotice>{error}</ErrorNotice>}
        </Dialog>
    );
}
