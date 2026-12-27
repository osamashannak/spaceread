import {useMemo, useState} from "react";
import {EyeOff} from "lucide-react";
import {DetailsLink} from "@/components/details/details_context";
import {IpLink, Stars, StatusBadge, WrittenText} from "@/components/review/review_parts";
import {Badge} from "@/components/ui/badge";
import {Button} from "@/components/ui/button";
import {listStyles} from "@/components/ui/list";
import {Empty, ErrorNotice, Filters, ListState, SearchBox} from "@/components/ui/page";
import {Select} from "@/components/ui/select";
import {useToast} from "@/components/ui/toast";
import {type AdminReview, type AdminSuspiciousReviewPair, hideSuspiciousReviewPairs, listAdminSuspiciousReviewPairs, reopenReview} from "@/lib/admin_api";
import {announce, useChanges} from "@/lib/changes";
import {count, errorMessage, formatDateTime} from "@/lib/format";
import {reviewStatus} from "@/lib/labels";
import {type GroupSort, type LinkedGroup, groupSorts, linkPairs, sortGroups} from "@/lib/linked_groups";
import {useList} from "@/lib/use_list";
import {useUrlFilters} from "@/lib/url_state";
import {type Certainty, FakesPage, Signals, certainties, fakesStyles as styles, maxPairs} from "@/pages/fakes";

type Pair = AdminSuspiciousReviewPair;
type Group = LinkedGroup<Pair, AdminReview>;
const defaults = {search: "", certainty: "5", sort: "recent"};
const idOf = (review: AdminReview) => review.id;

export function FakeReviewsPage() {
    const toast = useToast();
    const [filters, setFilters] = useUrlFilters(defaults);
    const {search, certainty} = filters;
    const list = useList<Pair>(JSON.stringify({search, certainty}), async (_, signal) => {
        const {pairs} = await listAdminSuspiciousReviewPairs(signal, {search, min_score: certainty, similarity_threshold: "0.5", visible: "both", professor_email: ""});
        return {items: pairs, hasMore: false};
    }, pair => `${pair.review_1.id}|${pair.review_2.id}`);
    const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
    // The review to keep in each group, when it isn't the newest.
    const [kept, setKept] = useState<Record<string, string>>({});
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");

    const groups = useMemo(
        () => sortGroups(linkPairs(list.items, pair => [pair.review_1, pair.review_2], idOf), filters.sort as GroupSort),
        [filters.sort, list.items],
    );
    const chosen = groups.filter(group => selected.has(group.key));
    const keptIn = (group: Group) => group.items.find(review => review.id === kept[group.key]) ?? group.items[0];

    const update = (reviews: AdminReview[]) => {
        const byId = new Map(reviews.map(review => [review.id, review]));
        list.setItems(current => current.map(pair => ({...pair, review_1: byId.get(pair.review_1.id) ?? pair.review_1, review_2: byId.get(pair.review_2.id) ?? pair.review_2})));
    };
    useChanges(change => {
        if (change.kind === "review") update([change.review]);
    });

    async function hide(targets: Group[], keepOne: boolean) {
        const hidden = targets.flatMap(group => group.items.filter(review => review.visible && (!keepOne || review.id !== keptIn(group).id))).map(idOf);
        setBusy(true);
        setError("");
        try {
            const response = await hideSuspiciousReviewPairs({
                pairs: targets.flatMap(group => group.pairs).map(pair => ({review_1_id: pair.review_1.id, review_2_id: pair.review_2.id})),
                ...(keepOne ? {keep_reviews: targets.map(group => ({review_id: keptIn(group).id}))} : {hide_all: true}),
                resolve_reports: true,
            });
            update(response.pairs.flatMap(pair => [pair.review_1, pair.review_2]));
            setSelected(new Set());
            announce({kind: "other"});
            toast(`${count(hidden.length, "review")} hidden`, () => void undo(hidden));
        } catch (err) {
            setError(errorMessage(err));
        } finally {
            setBusy(false);
        }
    }

    async function undo(ids: string[]) {
        try {
            for (const id of ids) announce({kind: "review", review: (await reopenReview(id)).review});
            toast("Decision undone");
        } catch (err) {
            toast(errorMessage(err));
        }
    }

    const change = (changes: Partial<typeof defaults>) => {
        setSelected(new Set());
        setFilters({...filters, ...changes});
    };

    return (
        <FakesPage description="Public reviews of one professor that look like they came from one person.">
            <Filters>
                <SearchBox placeholder="Search professor, review text or review ID" value={search} onSearch={next => change({search: next})}/>
                <Select aria-label="How likely" options={certainties} value={certainty as Certainty} onValue={next => change({certainty: next})}/>
                <Select aria-label="Order" options={groupSorts} value={filters.sort as GroupSort} onValue={sort => setFilters({...filters, sort})}/>
            </Filters>
            <ListState empty={<Empty title="No repeated reviews found"/>} list={list} shape="cards"/>
            {error && <ErrorNotice>{error}</ErrorNotice>}
            {groups.length > 0 && (
                <>
                    <div className={styles.toolbar}>
                        <label className={styles.all}>
                            <input
                                checked={chosen.length === groups.length}
                                className={listStyles.checkbox}
                                type="checkbox"
                                onChange={event => setSelected(new Set(event.target.checked ? groups.map(group => group.key) : []))}
                            />
                            Select all
                        </label>
                        <p>{count(groups.length, "group")}{list.items.length >= maxPairs && ". More may appear once you deal with these."}</p>
                    </div>
                    <div className={styles.groups}>
                        {groups.map(group => (
                            <ReviewGroup
                                busy={busy}
                                group={group}
                                keptId={keptIn(group).id}
                                key={group.key}
                                selected={selected.has(group.key)}
                                onHide={keepOne => void hide([group], keepOne)}
                                onKeep={id => setKept(current => ({...current, [group.key]: id}))}
                                onSelect={on => setSelected(current => {
                                    const next = new Set(current);
                                    if (on) next.add(group.key); else next.delete(group.key);
                                    return next;
                                })}
                            />
                        ))}
                    </div>
                </>
            )}
            {chosen.length > 0 && (
                <div className={listStyles.bar}>
                    <strong>{count(chosen.length, "group")} selected</strong>
                    <Button disabled={busy} type="button" variant="ghost" onClick={() => setSelected(new Set())}>Clear</Button>
                    <Button disabled={busy} type="button" variant="outline" onClick={() => void hide(chosen, false)}>Hide all</Button>
                    <Button disabled={busy} type="button" variant="destructive" onClick={() => void hide(chosen, true)}><EyeOff size={16}/> Keep one, hide the rest</Button>
                </div>
            )}
        </FakesPage>
    );
}

function ReviewGroup({group, keptId, selected, busy, onSelect, onKeep, onHide}: {
    group: Group;
    keptId: string;
    selected: boolean;
    busy: boolean;
    onSelect: (on: boolean) => void;
    onKeep: (id: string) => void;
    onHide: (keepOne: boolean) => void;
}) {
    const visible = group.items.filter(review => review.visible);
    const others = visible.filter(review => review.id !== keptId).length;
    const similarity = Math.max(...group.pairs.map(pair => pair.content_similarity));
    const [first] = group.items;
    return (
        <article className={styles.group} data-selected={selected || undefined}>
            <header className={styles.head}>
                <input aria-label={`Select the reviews of ${first.professor_name}`} checked={selected} className={listStyles.checkbox} type="checkbox" onChange={event => onSelect(event.target.checked)}/>
                <h2><DetailsLink dir="auto" id={first.professor_email} type="professor">{first.professor_name}</DetailsLink></h2>
                <span>{count(group.items.length, "review")}</span>
            </header>
            <Signals extra={similarity >= 0.5 ? [`${Math.round(similarity * 100)}% the same text`] : []} pairs={group.pairs} spanSeconds={group.spanSeconds}/>
            <ul className={styles.rows}>
                {group.items.map(review => (
                    <li className={styles.review} data-hiding={review.id !== keptId || undefined} key={review.id}>
                        <input aria-label="Keep this review" checked={review.id === keptId} name={group.key} title="Keep this one" type="radio" onChange={() => onKeep(review.id)}/>
                        <div>
                            <div className={styles.line}>
                                <Stars score={review.score} size={13}/>
                                {!review.visible && <StatusBadge status={reviewStatus({...review, reviewed: true})}/>}
                                {review.id === keptId && review.visible && <Badge variant="success">Keep</Badge>}
                                <time dateTime={review.created_at}>{formatDateTime(review.created_at)}</time>
                                {review.ip_address && <span><IpLink address={review.ip_address}/>{!review.ip_checked && <span title="At that time, senders could fake their address"> (unreliable)</span>}</span>}
                                <DetailsLink id={review.id} type="review">Details</DetailsLink>
                            </div>
                            <WrittenText clamp text={review.text}/>
                        </div>
                    </li>
                ))}
            </ul>
            <div className={styles.actions}>
                <Button disabled={busy || others === 0} size="sm" type="button" variant="destructive" onClick={() => onHide(true)}><EyeOff size={15}/> Keep one, hide {others}</Button>
                <Button disabled={busy || visible.length === 0} size="sm" type="button" variant="outline" onClick={() => onHide(false)}>Hide all</Button>
            </div>
        </article>
    );
}
