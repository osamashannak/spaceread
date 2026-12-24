import {useState} from "react";
import {DetailsLink} from "@/components/details/details_context";
import {Badge} from "@/components/ui/badge";
import {Button} from "@/components/ui/button";
import {Empty, ErrorNotice, FilterTabs, ListState, LoadMore, Page} from "@/components/ui/page";
import {useToast} from "@/components/ui/toast";
import {type AdminReviewAttachmentSummary, listAdminReviewPhotos, setReviewAttachmentVisibility} from "@/lib/admin_api";
import {announce, useChanges} from "@/lib/changes";
import {errorMessage, timeAgo} from "@/lib/format";
import {useList} from "@/lib/use_list";
import {useUrlParam} from "@/lib/url_state";
import {cn} from "@/lib/utils";
import styles from "./photos.module.scss";

type Photo = AdminReviewAttachmentSummary;
type Show = "" | "visible" | "hidden";
const tabs = [{value: "", label: "All"}, {value: "visible", label: "Public"}, {value: "hidden", label: "Hidden"}] as const;

export function PhotosPage() {
    const [show, setShow] = useUrlParam("visible");
    const visible = show as Show;
    const list = useList<Photo>(visible, async (offset, signal) => {
        const page = await listAdminReviewPhotos({visible: visible || "any", limit: 48, offset}, signal);
        return {items: page.attachments, hasMore: page.has_more};
    }, photo => photo.id);

    useChanges(change => {
        if (change.kind !== "review" || !change.review.attachment) return;
        const {id, visible: shown, reviewed} = change.review.attachment;
        list.setItems(current => current.map(item => item.id === id ? {...item, visible: shown, reviewed} : item));
    });

    return (
        <Page title="Photos">
            <FilterTabs label="Show" tabs={tabs} value={visible} onValue={value => setShow(value)}/>
            <ListState empty={<Empty title="No photos found"/>} list={list}/>
            <ul className={styles.grid}>{list.items.map(photo => <PhotoCard key={photo.id} photo={photo}/>)}</ul>
            {list.items.length > 0 && list.error && <ErrorNotice>{list.error}</ErrorNotice>}
            {list.hasMore && <LoadMore loading={list.loadingMore} onClick={list.loadMore}/>}
        </Page>
    );
}

function PhotoCard({photo}: { photo: Photo }) {
    const toast = useToast();
    const [busy, setBusy] = useState(false);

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
            <a className={cn(styles.photo, !photo.visible && styles.hidden)} href={photo.url} rel="noreferrer" target="_blank">
                <img alt={`Photo on a review of ${photo.professor_name}`} loading="lazy" referrerPolicy="no-referrer" src={photo.url}/>
                {!photo.visible && <span><Badge variant="danger">Hidden</Badge></span>}
            </a>
            <div className={styles.caption}>
                <DetailsLink dir="auto" id={photo.review_id!} type="review">{photo.professor_name}</DetailsLink>
                <p>{timeAgo(photo.created_at)}</p>
            </div>
            <div className={styles.actions}>
                <Button disabled={busy} size="sm" type="button" variant="outline" onClick={() => void decide(!photo.visible)}>{photo.visible ? "Hide photo" : "Make public"}</Button>
            </div>
        </li>
    );
}
