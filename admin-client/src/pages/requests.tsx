import {type FormEvent, useState} from "react";
import {Check, Plus, Search} from "lucide-react";
import {DetailsLink} from "@/components/details/details_context";
import {ProfessorPicker} from "@/components/details/professor_picker";
import {SentFrom} from "@/components/review/review_parts";
import {Badge} from "@/components/ui/badge";
import {Button} from "@/components/ui/button";
import {Dialog} from "@/components/ui/dialog";
import {Input} from "@/components/ui/input";
import {listStyles} from "@/components/ui/list";
import {Empty, ErrorNotice, FilterTabs, Filters, ListState, LoadMore, Page, SearchBox, Spinner} from "@/components/ui/page";
import {useToast} from "@/components/ui/toast";
import {type AdminProfessorRequest, type AdminProfessorRequestDecisionBody, decideAdminProfessorRequestGroup, listAdminProfessorRequests} from "@/lib/admin_api";
import {announce} from "@/lib/changes";
import {count, errorMessage, timeAgo} from "@/lib/format";
import type {Status} from "@/lib/labels";
import {useList} from "@/lib/use_list";
import {useUrlFilters} from "@/lib/url_state";
import styles from "./requests.module.scss";

type Tab = "listed" | "new" | "all";
/** Everyone who asked for the same professor. One decision answers them all. */
type Group = { id: string; requests: AdminProfessorRequest[] };
type Details = { name: string; email: string; university: string; college: string };
type Asking = { group: Group; action: "add" | "listed" | "decline" };

const defaults = {tab: "listed", search: ""};
const pageSize = 50;

export function RequestsPage() {
    const toast = useToast();
    const [filters, setFilters] = useUrlFilters(defaults);
    const tab = filters.tab as Tab;
    const [counts, setCounts] = useState<{ listed: number; new: number }>();
    const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
    const [asking, setAsking] = useState<Asking | null>(null);
    const [busy, setBusy] = useState(false);

    const list = useList<Group>(JSON.stringify(filters), async (offset, signal) => {
        const page = await listAdminProfessorRequests(signal, {
            status: tab === "all" ? "all" : "pending",
            duplicate: tab === "listed" ? "likely" : tab === "new" ? "not_likely" : "all",
            search: filters.search,
            limit: pageSize,
            offset,
        });
        if (tab !== "all") {
            const {likely, not_likely} = page.duplicate_group_counts ?? page.duplicate_counts;
            setCounts({listed: likely, new: not_likely});
        }
        const items = groupRequests(page.requests);
        return {items, hasMore: items.length > 0 && offset + items.length < page.group_total};
    }, group => group.id);

    const change = (changes: Partial<typeof defaults>) => {
        setSelected(new Set());
        setFilters({...filters, ...changes});
    };

    async function decide(group: Group, body: AdminProfessorRequestDecisionBody) {
        const {affected_count: affected} = await decideAdminProfessorRequestGroup(pendingIn(group)[0].id, body);
        if (tab === "all") list.reload(); else list.remove([group.id]);
        setCounts(current => current && tab !== "all" ? {...current, [tab]: Math.max(current[tab] - 1, 0)} : current);
        announce({kind: "other"});
        return affected;
    }

    async function markListed(groups: Group[]) {
        setBusy(true);
        let done = 0;
        try {
            for (const group of groups) {
                await decide(group, {decision: "mark_duplicate", resolved_professor_email: bestMatch(group)!.email});
                done++;
            }
            toast(groups.length === 1 ? "Marked as already listed" : `${count(done, "professor")} marked as already listed`);
        } catch (err) {
            toast(done > 0 ? `${done} of ${groups.length} done, then it stopped. ${errorMessage(err)}` : errorMessage(err));
        } finally {
            setSelected(new Set());
            setBusy(false);
        }
    }

    const selectable = tab === "listed" ? list.items.filter(bestMatch) : [];
    const chosen = selectable.filter(group => selected.has(group.id));

    return (
        <Page title="Professor requests">
            <FilterTabs
                label="Show"
                tabs={[{value: "listed", label: "Probably listed already", count: counts?.listed}, {value: "new", label: "New", count: counts?.new}, {value: "all", label: "All requests"}]}
                value={tab}
                onValue={value => change({tab: value})}
            />
            <Filters><SearchBox placeholder="Search name, email, university or ID" value={filters.search} onSearch={search => change({search})}/></Filters>
            <ListState empty={<Empty title={filters.search ? "No requests found" : "No requests waiting"}/>} list={list} shape="cards"/>
            {selectable.length > 0 && (
                <div className={styles.toolbar}>
                    <label>
                        <input
                            checked={chosen.length === selectable.length}
                            className={listStyles.checkbox}
                            type="checkbox"
                            onChange={event => setSelected(new Set(event.target.checked ? selectable.map(group => group.id) : []))}
                        />
                        Select all
                    </label>
                </div>
            )}
            <div className={styles.groups}>
                {list.items.map(group => (
                    <RequestCard
                        busy={busy}
                        comparing={tab === "listed"}
                        group={group}
                        key={group.id}
                        selected={selected.has(group.id)}
                        onAsk={action => setAsking({group, action})}
                        onListed={() => void markListed([group])}
                        onSelect={tab === "listed" ? on => setSelected(current => {
                            const next = new Set(current);
                            if (on) next.add(group.id); else next.delete(group.id);
                            return next;
                        }) : undefined}
                    />
                ))}
            </div>
            {list.items.length > 0 && list.error && <ErrorNotice>{list.error}</ErrorNotice>}
            {list.hasMore && <LoadMore loading={list.loadingMore} onClick={list.loadMore}/>}
            {chosen.length > 0 && (
                <div className={listStyles.bar}>
                    <strong>{count(chosen.length, "professor")} selected</strong>
                    <Button disabled={busy} type="button" variant="ghost" onClick={() => setSelected(new Set())}>Clear</Button>
                    <Button disabled={busy} type="button" onClick={() => void markListed(chosen)}>{busy ? <Spinner/> : <Check size={16}/>} All already listed</Button>
                </div>
            )}
            {asking && <DecisionDialog {...asking} onClose={() => setAsking(null)} onDecide={decide}/>}
        </Page>
    );
}

function RequestCard({group, comparing, selected, busy, onSelect, onListed, onAsk}: {
    group: Group;
    comparing: boolean;
    selected: boolean;
    busy: boolean;
    onSelect?: (on: boolean) => void;
    onListed: () => void;
    onAsk: (action: Asking["action"]) => void;
}) {
    const details = bestDetails(group);
    const match = bestMatch(group);
    const check = bestCheck(group);
    const pending = pendingIn(group);
    const others = [...new Set(group.requests.map(request => request.professor_name.trim()))].filter(name => name !== details.name);
    const newest = group.requests.map(request => request.created_at).sort().reverse()[0];

    return (
        <article className={styles.group} data-selected={selected || undefined}>
            {onSelect && match && <input aria-label={`Select ${details.name}`} checked={selected} className={listStyles.checkbox} type="checkbox" onChange={event => onSelect(event.target.checked)}/>}
            <div className={styles.body}>
                <div className={styles.pair}>
                    <div className={styles.professor}>
                        {comparing && <h3>Requested</h3>}
                        <strong><bdi>{details.name}</bdi></strong>
                        {details.email ? <p>{details.email}</p> : <p className={styles.missing}>No email</p>}
                        <p dir="auto">{[details.college, details.university].filter(Boolean).join(", ")}</p>
                        {others.length > 0 && <p dir="auto">Also written {others.slice(0, 3).join(", ")}</p>}
                    </div>
                    {match && pending.length > 0 && (
                        <div className={styles.professor}>
                            <h3>{comparing ? "On SpaceRead" : "Closest on SpaceRead"}</h3>
                            <DetailsLink id={match.email} type="professor"><bdi>{match.name}</bdi></DetailsLink>
                            <p>{match.email}</p>
                            <p dir="auto">{[match.college, match.university].filter(Boolean).join(", ")}</p>
                            {!match.visible && <Badge variant="danger">Hidden from the site</Badge>}
                        </div>
                    )}
                </div>
                {check && (
                    <p className={styles.check}>
                        <Search aria-hidden="true" size={16}/>
                        <span>{check.note}{check.url && <> <a href={check.url} rel="noreferrer" target="_blank">See the page</a></>}</span>
                    </p>
                )}
                <div className={styles.meta}>
                    {pending.length === 0 && <Badge variant={outcome(group.requests[0]).tone}>{outcome(group.requests[0]).label}</Badge>}
                    <span>Requested {count(group.requests.length, "time")}, last {timeAgo(newest)}</span>
                    <DetailsLink id={group.requests[0].session_id} type="session">Who asked</DetailsLink>
                </div>
                {group.requests.map((request, index) => <SentFrom author={request} key={request.id} label={group.requests.length > 1 ? `Request ${index + 1} sent from` : "Sent from"}/>)}
                {pending.length > 0 && (
                    <div className={styles.actions}>
                        {comparing && match ? (
                            <>
                                <Button disabled={busy} type="button" onClick={onListed}><Check size={16}/> Same professor</Button>
                                <Button disabled={busy} type="button" variant="outline" onClick={() => onAsk("listed")}>Someone else</Button>
                                <Button disabled={busy} type="button" variant="outline" onClick={() => onAsk("add")}>Add as new</Button>
                            </>
                        ) : (
                            <>
                                <Button disabled={busy} type="button" onClick={() => onAsk("add")}><Plus size={16}/> Add professor</Button>
                                <Button disabled={busy} type="button" variant="outline" onClick={() => onAsk("listed")}>Already listed</Button>
                            </>
                        )}
                        <Button disabled={busy} type="button" variant="ghost" onClick={() => onAsk("decline")}>Decline</Button>
                    </div>
                )}
            </div>
        </article>
    );
}

function DecisionDialog({group, action, onClose, onDecide}: Asking & { onClose: () => void; onDecide: (group: Group, body: AdminProfessorRequestDecisionBody) => Promise<number> }) {
    const toast = useToast();
    const [details, setDetails] = useState(() => bestDetails(group));
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");
    const patch = (changes: Partial<Details>) => setDetails(current => ({...current, ...changes}));

    async function decide(body: AdminProfessorRequestDecisionBody, message: string) {
        setBusy(true);
        setError("");
        try {
            await onDecide(group, body);
            toast(message);
            onClose();
        } catch (err) {
            setError(errorMessage(err));
            setBusy(false);
        }
    }

    const close = () => !busy && onClose();
    const cancel = <Button disabled={busy} type="button" variant="ghost" onClick={onClose}>Cancel</Button>;

    if (action === "decline") {
        return (
            <Dialog
                actions={<>{cancel}<Button disabled={busy} type="button" variant="destructive" onClick={() => void decide({decision: "reject"}, "Request declined")}>{busy && <Spinner/>} Decline</Button></>}
                title="Decline this request?"
                onClose={close}
            >
                <p><bdi>{details.name}</bdi> won’t be added. This can’t be undone.</p>
                {error && <ErrorNotice>{error}</ErrorNotice>}
            </Dialog>
        );
    }

    if (action === "listed") {
        return (
            <Dialog actions={cancel} title="Which professor is it?" onClose={close}>
                <ProfessorPicker placeholder="Search name or email" onPick={professor => void decide({decision: "mark_duplicate", resolved_professor_email: professor.email}, "Marked as already listed")}/>
                {error && <ErrorNotice>{error}</ErrorNotice>}
            </Dialog>
        );
    }

    return (
        <Dialog actions={<>{cancel}<Button disabled={busy} form="add-professor" type="submit">{busy ? <Spinner/> : <Plus size={16}/>} Add professor</Button></>} title="Add professor" onClose={close}>
            <form className={styles.form} id="add-professor" onSubmit={(event: FormEvent) => {
                event.preventDefault();
                void decide({
                    decision: "approve",
                    professor_name: details.name.trim(),
                    professor_email: details.email.trim().toLowerCase(),
                    university: details.university.trim(),
                    college: details.college.trim(),
                }, "Professor added");
            }}>
                <label>Name<Input dir="auto" maxLength={120} required value={details.name} onChange={event => patch({name: event.target.value})}/></label>
                <label>Email<Input autoCapitalize="none" maxLength={254} required type="email" value={details.email} onChange={event => patch({email: event.target.value})}/></label>
                <label>University<Input maxLength={120} required value={details.university} onChange={event => patch({university: event.target.value})}/></label>
                <label>College<Input maxLength={200} required value={details.college} onChange={event => patch({college: event.target.value})}/></label>
            </form>
            {error && <ErrorNotice>{error}</ErrorNotice>}
        </Dialog>
    );
}

function groupRequests(requests: AdminProfessorRequest[]): Group[] {
    const groups = new Map<string, Group>();
    for (const request of requests) {
        const id = request.related_group_id || request.id;
        const group = groups.get(id);
        if (group) group.requests.push(request); else groups.set(id, {id, requests: [request]});
    }
    return [...groups.values()];
}

function pendingIn(group: Group) {
    return group.requests.filter(request => request.status === "pending");
}

/** The university's own details, and what's missing there from the students. */
function bestDetails(group: Group): Details {
    const check = bestCheck(group);
    const first = (pick: (request: AdminProfessorRequest) => string | undefined) => group.requests.map(request => pick(request)?.trim()).find(Boolean) ?? "";
    return {
        name: check?.name || first(request => request.professor_name),
        email: check?.email || first(request => request.professor_email),
        university: check?.university || first(request => request.university),
        college: check?.college || first(request => request.college),
    };
}

/** The daily check of a request that names someone, or else of any request. */
function bestCheck(group: Group) {
    const checks = group.requests.flatMap(request => request.check ?? []);
    return checks.find(check => check.name) ?? checks[0];
}

const matchOrder = ["exact_email", "same_university_name", "similar_name"];

function bestMatch(group: Group) {
    return group.requests.flatMap(request => request.matches ?? [])
        .sort((a, b) => matchOrder.indexOf(a.match_type) - matchOrder.indexOf(b.match_type) || b.name_similarity - a.name_similarity)[0];
}

function outcome(request: AdminProfessorRequest): Status {
    if (request.status === "approved") return {label: "Added", tone: "success"};
    return request.resolved_professor_email ? {label: "Already listed", tone: "info"} : {label: "Declined", tone: "danger"};
}
