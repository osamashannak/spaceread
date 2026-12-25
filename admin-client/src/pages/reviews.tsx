import {useState} from "react";
import {EyeOff} from "lucide-react";
import {useDetails} from "@/components/details/details_context";
import {InlineReasonPicker} from "@/components/queue/reason_picker";
import {ReviewFacts, ReviewMedia, StatusBadge, WrittenText, reportSummary} from "@/components/review/review_parts";
import {Badge} from "@/components/ui/badge";
import {Button} from "@/components/ui/button";
import {Dialog} from "@/components/ui/dialog";
import {ListItem, listStyles} from "@/components/ui/list";
import {Blank, Empty, ErrorNotice, Filters, ListState, LoadMore, Page, SearchBox} from "@/components/ui/page";
import {Select} from "@/components/ui/select";
import {useToast} from "@/components/ui/toast";
import {useAdminData} from "@/layouts/admin_data";
import {type AdminReview, type AdminReviewFilters, listAdminReviews, setReviewVisibility} from "@/lib/admin_api";
import {announce, useChanges} from "@/lib/changes";
import {count, errorMessage} from "@/lib/format";
import {reviewStatus} from "@/lib/labels";
import {useList} from "@/lib/use_list";
import {useUrlFilters} from "@/lib/url_state";

type Status = "any" | "visible" | "hidden" | "deleted";
type Content = "any" | "media" | "verified";
const defaults = {search: "", status: "any", rating: "any", content: "any", from: "", sort: "newest"};
const pageSize = 50;

const statuses = [{value: "any", label: "Any status"}, {value: "visible", label: "Public"}, {value: "hidden", label: "Hidden"}, {value: "deleted", label: "Deleted by the student"}] as const;
const ratings = [{value: "any", label: "Any rating"}, {value: "low", label: "1 or 2 stars"}, {value: "middle", label: "3 stars"}, {value: "high", label: "4 or 5 stars"}] as const;
const contents = [{value: "any", label: "All reviews"}, {value: "media", label: "With a photo or GIF"}, {value: "verified", label: "Verified students"}] as const;
const periods = [{value: "", label: "Any time"}, {value: "7", label: "Last 7 days"}, {value: "30", label: "Last 30 days"}, {value: "365", label: "Last year"}] as const;
const sorts = [{value: "newest", label: "Newest first"}, {value: "oldest", label: "Oldest first"}, {value: "most_reports", label: "Most reports"}] as const;
const scoreRanges: Record<string, [string, string]> = {low: ["1", "2"], middle: ["3", "3"], high: ["4", "5"]};

function toQuery(filters: typeof defaults): AdminReviewFilters {
    const status = filters.status as Status;
    const content = filters.content as Content;
    const [score_min, score_max] = scoreRanges[filters.rating] ?? [];
    const days = Number(filters.from);
    return {
        needs_attention: false,
        sort: filters.sort as AdminReviewFilters["sort"],
        search: filters.search,
        deleted: status === "deleted" ? "only" : "exclude",
        visible: status === "visible" || status === "hidden" ? status : "any",
        media: content === "media" ? "with_media" : "any",
        student_verified: content === "verified" ? "verified" : "any",
        created_from: days > 0 ? new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10) : undefined,
        score_min,
        score_max,
    };
}

export function ReviewsPage() {
    const {open} = useDetails();
    const [filters, setFilters] = useUrlFilters(defaults);
    const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
    const [hiding, setHiding] = useState(false);
    const key = JSON.stringify(filters);
    const list = useList<AdminReview>(key, async (offset, signal) => {
        const {reviews, total} = await listAdminReviews(toQuery(filters), {limit: pageSize, offset}, signal);
        return {items: reviews, hasMore: offset + reviews.length < total && reviews.length > 0, total};
    }, review => review.id);
    const {items, setItems} = list;

    useChanges(change => {
        if (change.kind === "review") setItems(current => current.map(item => item.id === change.review.id ? change.review : item));
    });

    const change = (changes: Partial<typeof defaults>) => {
        setSelected(new Set());
        setFilters({...filters, ...changes});
    };
    const chosen = items.filter(review => selected.has(review.id) && review.visible);
    const toggle = (id: string) => setSelected(current => {
        const next = new Set(current);
        if (!next.delete(id)) next.add(id);
        return next;
    });

    return (
        <Page title="All reviews">
            <Filters>
                <SearchBox placeholder="Search text, professor, email or ID" value={filters.search} onSearch={search => change({search})}/>
                <Select aria-label="Status" options={statuses} value={filters.status as Status} onValue={status => change({status})}/>
                <Select aria-label="Rating" options={ratings} value={filters.rating as typeof ratings[number]["value"]} onValue={rating => change({rating})}/>
                <Select aria-label="Kind" options={contents} value={filters.content as Content} onValue={content => change({content})}/>
                <Select aria-label="Posted" options={periods} value={filters.from as typeof periods[number]["value"]} onValue={from => change({from})}/>
                <Select aria-label="Order" options={sorts} value={filters.sort as typeof sorts[number]["value"]} onValue={sort => change({sort})}/>
            </Filters>
            {(items.length > 0 || list.status === "loading") && <p className={listStyles.total}>{items.length > 0 ? count(list.total ?? items.length, "review") : <Blank width="90px"/>}</p>}
            <ListState empty={<Empty title="No reviews match">Try fewer filters.</Empty>} list={list}/>
            {items.length > 0 && (
                <>
                    <ul className={listStyles.list}>
                        {items.map(review => (
                            <ListItem
                                badges={<><StatusBadge status={reviewStatus(review)}/>{reportSummary(review.reports) && <Badge variant="warning">{reportSummary(review.reports)}</Badge>}</>}
                                before={<input aria-label={`Select the review of ${review.professor_name}`} checked={selected.has(review.id)} className={listStyles.checkbox} disabled={!review.visible} type="checkbox" onChange={() => toggle(review.id)}/>}
                                key={review.id}
                                selected={selected.has(review.id)}
                                time={review.created_at}
                                title={review.professor_name}
                                onOpen={() => open("review", review.id)}
                            >
                                <WrittenText clamp text={review.text}/>
                                <ReviewMedia review={review} small/>
                                <ReviewFacts review={review}>{review.replies.length > 0 && <span>{count(review.replies.length, "reply", "replies")}</span>}</ReviewFacts>
                            </ListItem>
                        ))}
                    </ul>
                    {list.error && <ErrorNotice>{list.error}</ErrorNotice>}
                    {list.hasMore && <LoadMore loading={list.loadingMore} onClick={list.loadMore}/>}
                </>
            )}
            {chosen.length > 0 && (
                <div className={listStyles.bar}>
                    <strong>{count(chosen.length, "review")} selected</strong>
                    <Button type="button" variant="ghost" onClick={() => setSelected(new Set())}>Clear</Button>
                    <Button type="button" variant="destructive" onClick={() => setHiding(true)}><EyeOff size={16}/> Hide</Button>
                </div>
            )}
            {hiding && <HideDialog reviews={chosen} onClose={() => setHiding(false)} onDone={() => {
                setHiding(false);
                setSelected(new Set());
            }}/>}
        </Page>
    );
}

function HideDialog({reviews, onClose, onDone}: { reviews: AdminReview[]; onClose: () => void; onDone: () => void }) {
    const {reasons} = useAdminData();
    const toast = useToast();
    const [done, setDone] = useState<number | null>(null);
    const [error, setError] = useState("");
    // The list gets shorter as reviews are hidden, so keep what was chosen.
    const [targets] = useState(reviews);

    async function hide(reasonCode: string) {
        setError("");
        setDone(0);
        let hidden = 0;
        for (const review of targets) {
            try {
                const response = await setReviewVisibility(review.id, {visible: false, reason_code: reasonCode});
                announce({kind: "review", review: response.review});
                setDone(++hidden);
            } catch (err) {
                setError(`${count(hidden, "review")} hidden, then it stopped. ${errorMessage(err)}`);
                setDone(null);
                return;
            }
        }
        toast(`${count(hidden, "review")} hidden`);
        onDone();
    }

    return (
        <Dialog title={`Hide ${count(targets.length, "review")}?`} onClose={() => done === null && (error ? onDone() : onClose())}>
            {error ? <><ErrorNotice>{error}</ErrorNotice><div><Button type="button" onClick={onDone}>Close</Button></div></>
                : done !== null ? <p role="status">{done} of {targets.length} hidden…</p>
                : <InlineReasonPicker busy={false} reasons={reasons} title="Why?" onCancel={onClose} onPick={code => void hide(code)}/>}
        </Dialog>
    );
}
