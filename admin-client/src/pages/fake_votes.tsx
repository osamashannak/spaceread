import {useMemo, useState} from "react";
import {ThumbsDown, ThumbsUp, Trash2} from "lucide-react";
import {DetailsLink} from "@/components/details/details_context";
import {IpLink, StatusBadge, WrittenText} from "@/components/review/review_parts";
import {Button} from "@/components/ui/button";
import {Dialog} from "@/components/ui/dialog";
import {listStyles} from "@/components/ui/list";
import {Empty, ErrorNotice, Filters, ListState, SearchBox, Spinner} from "@/components/ui/page";
import {Select} from "@/components/ui/select";
import {useToast} from "@/components/ui/toast";
import {type AdminReviewRating, type AdminSuspiciousReviewRatingFilters, type AdminSuspiciousReviewRatingPair, deleteAdminReviewRatings, listAdminSuspiciousReviewRatingPairs} from "@/lib/admin_api";
import {announce} from "@/lib/changes";
import {count, deviceName, errorMessage, formatDateTime, formatNumber} from "@/lib/format";
import {reviewStatus} from "@/lib/labels";
import {type GroupSort, type LinkedGroup, groupSorts, linkPairs, sortGroups} from "@/lib/linked_groups";
import {useList} from "@/lib/use_list";
import {useUrlFilters} from "@/lib/url_state";
import {type Certainty, FakesPage, Signals, certainties, fakesStyles as styles, maxPairs} from "@/pages/fakes";

type Pair = AdminSuspiciousReviewRatingPair;
type Group = LinkedGroup<Pair, AdminReviewRating>;
type Value = AdminSuspiciousReviewRatingFilters["value"];

const defaults = {search: "", certainty: "5", value: "any", sort: "recent"};
const values = [{value: "any", label: "All votes"}, {value: "like", label: "Only likes"}, {value: "dislike", label: "Only dislikes"}, {value: "mixed", label: "Likes and dislikes"}] as const;
const keyOf = (rating: AdminReviewRating) => `${rating.review_id}:${rating.session_id}`;

export function FakeVotesPage() {
    const [filters, setFilters] = useUrlFilters(defaults);
    const {search, certainty, value} = filters;
    const list = useList<Pair>(JSON.stringify({search, certainty, value}), async (_, signal) => {
        const {pairs} = await listAdminSuspiciousReviewRatingPairs(signal, {search, min_score: certainty, value: value as Value, visible: "visible", review_id: "", professor_email: ""});
        return {items: pairs, hasMore: false};
    }, pair => `${keyOf(pair.rating_1)}|${keyOf(pair.rating_2)}`);
    const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
    const [confirming, setConfirming] = useState(false);

    const groups = useMemo(
        () => sortGroups(linkPairs(list.items, pair => [pair.rating_1, pair.rating_2], keyOf), filters.sort as GroupSort),
        [filters.sort, list.items],
    );
    const votes = groups.flatMap(group => group.items);
    const chosen = votes.filter(vote => selected.has(keyOf(vote)));

    const change = (changes: Partial<typeof defaults>) => {
        setSelected(new Set());
        setFilters({...filters, ...changes});
    };
    const select = (keys: string[], on: boolean) => setSelected(current => {
        const next = new Set(current);
        keys.forEach(key => on ? next.add(key) : next.delete(key));
        return next;
    });
    const selectOnly = (group: Group, from: number) => {
        select(group.items.map(keyOf), false);
        select(group.items.slice(from).map(keyOf), true);
    };

    return (
        <FakesPage description="Votes on one review that look like they came from one person.">
            <Filters>
                <SearchBox placeholder="Search professor, review text or review ID" value={search} onSearch={next => change({search: next})}/>
                <Select aria-label="How likely" options={certainties} value={certainty as Certainty} onValue={next => change({certainty: next})}/>
                <Select aria-label="Votes" options={values} value={value as Value} onValue={next => change({value: next})}/>
                <Select aria-label="Order" options={groupSorts} value={filters.sort as GroupSort} onValue={sort => setFilters({...filters, sort})}/>
            </Filters>
            <ListState empty={<Empty title="No repeated votes found"/>} list={list} shape="cards"/>
            {groups.length > 0 && (
                <>
                    <div className={styles.toolbar}>
                        <p>{count(votes.length, "vote")} on {count(new Set(votes.map(vote => vote.review_id)).size, "review")}{list.items.length >= maxPairs && ". More may appear once you deal with these."}</p>
                        <div className={styles.actions}>
                            <Button size="sm" type="button" variant="outline" onClick={() => setSelected(new Set(groups.flatMap(group => group.items.slice(1).map(keyOf))))}>Select all but the newest</Button>
                            <Button size="sm" type="button" variant="outline" onClick={() => setSelected(new Set(votes.map(keyOf)))}>Select all</Button>
                        </div>
                    </div>
                    <div className={styles.groups}>
                        {groups.map(group => (
                            <VoteGroup group={group} key={group.key} selected={selected} onSelect={select} onSelectFrom={from => selectOnly(group, from)}/>
                        ))}
                    </div>
                </>
            )}
            {chosen.length > 0 && (
                <div className={listStyles.bar}>
                    <strong>{count(chosen.length, "vote")} selected</strong>
                    <Button type="button" variant="ghost" onClick={() => setSelected(new Set())}>Clear</Button>
                    <Button type="button" variant="destructive" onClick={() => setConfirming(true)}><Trash2 size={16}/> Delete</Button>
                </div>
            )}
            {confirming && (
                <DeleteDialog votes={chosen} onClose={() => setConfirming(false)} onDeleted={() => {
                    setConfirming(false);
                    setSelected(new Set());
                    list.reload();
                }}/>
            )}
        </FakesPage>
    );
}

function VoteGroup({group, selected, onSelect, onSelectFrom}: {
    group: Group;
    selected: ReadonlySet<string>;
    onSelect: (keys: string[], on: boolean) => void;
    onSelectFrom: (index: number) => void;
}) {
    const {review} = group.pairs[0];
    const anySelected = group.items.some(vote => selected.has(keyOf(vote)));
    return (
        <article className={styles.group} data-selected={anySelected || undefined}>
            <header className={styles.head}>
                <h2><DetailsLink dir="auto" id={review.id} type="review">{review.professor_name}</DetailsLink></h2>
                {!review.visible && <StatusBadge status={reviewStatus({...review, reviewed: true})}/>}
                <span>{formatNumber(review.like_count)} likes, {formatNumber(review.dislike_count)} dislikes in total</span>
            </header>
            <div className={styles.quote}><WrittenText clamp text={review.text}/></div>
            <Signals pairs={group.pairs} spanSeconds={group.spanSeconds}/>
            <ul className={styles.rows}>
                {group.items.map(vote => {
                    const key = keyOf(vote);
                    return (
                        <li key={key}>
                            <label className={styles.vote}>
                                <input checked={selected.has(key)} className={listStyles.checkbox} type="checkbox" onChange={event => onSelect([key], event.target.checked)}/>
                                <span className={styles.kind}>{vote.value === "like" ? <><ThumbsUp size={15}/> Like</> : <><ThumbsDown size={15}/> Dislike</>}</span>
                                <span className={styles.muted}><DetailsLink id={vote.session_id} type="session">Their activity</DetailsLink></span>
                                <span className={styles.muted}>{vote.ip_address && <IpLink address={vote.ip_address}/>}{!vote.ip_checked && <span title="At that time, senders could fake their address"> (unreliable)</span>}</span>
                                <span className={styles.muted}>{deviceName(vote.user_agent)}</span>
                                <time dateTime={vote.created_at}>{formatDateTime(vote.created_at)}</time>
                            </label>
                        </li>
                    );
                })}
            </ul>
            <div className={styles.actions}>
                <Button size="sm" type="button" variant="outline" onClick={() => onSelectFrom(1)}>Select all but the newest</Button>
                <Button size="sm" type="button" variant="outline" onClick={() => onSelectFrom(0)}>Select all {group.items.length}</Button>
                {anySelected && <Button size="sm" type="button" variant="ghost" onClick={() => onSelect(group.items.map(keyOf), false)}>Clear</Button>}
            </div>
        </article>
    );
}

function DeleteDialog({votes, onClose, onDeleted}: { votes: AdminReviewRating[]; onClose: () => void; onDeleted: () => void }) {
    const toast = useToast();
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");
    const likes = votes.filter(vote => vote.value === "like").length;
    const reviews = new Set(votes.map(vote => vote.review_id)).size;

    async function remove() {
        setBusy(true);
        setError("");
        try {
            const response = await deleteAdminReviewRatings({ratings: votes.map(vote => ({review_id: vote.review_id, session_id: vote.session_id}))});
            announce({kind: "other"});
            toast(`${count(response.deleted_count, "vote")} deleted`);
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
                    <Button disabled={busy} type="button" variant="destructive" onClick={() => void remove()}>{busy ? <Spinner/> : <Trash2 size={16}/>} Delete {formatNumber(votes.length)}</Button>
                </>
            )}
            title={`Delete ${count(votes.length, "vote")}?`}
            onClose={() => !busy && onClose()}
        >
            <p>{count(likes, "like")} and {count(votes.length - likes, "dislike")} will be removed from {count(reviews, "review")}. This can’t be undone.</p>
            {error && <ErrorNotice>{error}</ErrorNotice>}
        </Dialog>
    );
}
