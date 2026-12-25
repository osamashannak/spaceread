import {useCallback, useEffect, useRef, useState} from "react";
import {Check, ExternalLink, EyeOff, PanelRight, RefreshCw, SkipForward, Undo2} from "lucide-react";
import {DetailsLink, useDetails} from "@/components/details/details_context";
import {DecisionHistory} from "@/components/details/history";
import {scrollWithKey, useQueueKeys} from "@/components/queue/keys";
import queueStyles from "@/components/queue/queue.module.scss";
import {ReasonPicker, useReasonChoice} from "@/components/queue/reason_picker";
import {Identity, ReviewFacts, ReviewMedia, StatusBadge, WrittenText} from "@/components/review/review_parts";
import {Badge} from "@/components/ui/badge";
import {Button} from "@/components/ui/button";
import {Key} from "@/components/ui/key";
import {Empty, ErrorNotice, Loading, usePageTitle} from "@/components/ui/page";
import {Select, type SelectOption} from "@/components/ui/select";
import {useAdminData} from "@/layouts/admin_data";
import {type AdminReview, type AdminReviewFilters, type AdminReviewReport, listAdminReviews, reopenReview, setReviewVisibility} from "@/lib/admin_api";
import {announce, useChanges} from "@/lib/changes";
import {count, errorMessage, formatNumber, timeAgo} from "@/lib/format";
import {isHeld, parseReport, reviewStatus} from "@/lib/labels";
import {publicSiteUrl} from "@/lib/public_site";
import {useUrlParam} from "@/lib/url_state";
import styles from "./review_queue.module.scss";

type Sort = AdminReviewFilters["sort"];
type Queue = {
    title: string;
    filters: Omit<AdminReviewFilters, "sort">;
    sorts: SelectOption<Sort>[];
    /** Whether a review still belongs in this queue. */
    needsDecision: (review: AdminReview) => boolean;
    keep: string;
    hide: string;
    why: string;
    empty: [title: string, text: string];
};

const queues: Record<"reported" | "held", Queue> = {
    reported: {
        title: "Reported reviews",
        filters: {needs_attention: true, open_reports: "has"},
        sorts: [{value: "new_reports", label: "Newest reports"}, {value: "most_reports", label: "Most reports"}, {value: "newest", label: "Newest reviews"}, {value: "oldest", label: "Oldest reviews"}],
        needsDecision: review => !review.deleted_at && review.reports.some(report => !report.resolved),
        keep: "Keep public",
        hide: "Hide",
        why: "Why hide it?",
        empty: ["No reports to check", "Reviews appear here when a student reports them."],
    },
    held: {
        title: "Held by the filter",
        filters: {needs_attention: false, visible: "hidden", reviewed: "not_reviewed"},
        sorts: [{value: "newest", label: "Newest first"}, {value: "oldest", label: "Oldest first"}],
        needsDecision: isHeld,
        keep: "Make public",
        hide: "Keep hidden",
        why: "Why keep it hidden?",
        empty: ["No reviews are being held", "Reviews appear here when the filter hides them as they are posted."],
    },
};

const pageSize = 50;

export function ReviewQueuePage({kind}: { kind: keyof typeof queues }) {
    const config = queues[kind];
    const [sortParam, setSort] = useUrlParam("sort");
    const sort = config.sorts.find(option => option.value === sortParam)?.value ?? config.sorts[0].value;
    const {counts, reasons} = useAdminData();
    const details = useDetails();
    const [queue, setQueue] = useState<AdminReview[]>([]);
    const [past, setPast] = useState<{ review: AdminReview; skipped: boolean }[]>([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");
    const [busy, setBusy] = useState(false);
    const busyRef = useRef(false);
    const handled = useRef(new Set<string>());
    const contentRef = useRef<HTMLDivElement>(null);
    usePageTitle(config.title);

    const review = queue[0];
    const skipped = past.filter(item => item.skipped).length;
    const waiting = counts?.[kind === "reported" ? "reported_reviews" : "held_reviews"];

    const load = useCallback(async (signal?: AbortSignal) => {
        setLoading(true);
        setError("");
        try {
            // Skipped reviews stay in the server's list, so look past them.
            for (let offset = 0; ; offset += pageSize) {
                const {reviews} = await listAdminReviews({...queues[kind].filters, sort}, {limit: pageSize, offset}, signal);
                const next = reviews.filter(item => !handled.current.has(item.id));
                if (next.length > 0 || reviews.length < pageSize) {
                    setQueue(next);
                    break;
                }
            }
        } catch (err) {
            if (!signal?.aborted) setError(errorMessage(err, "Check your connection and try again."));
        } finally {
            if (!signal?.aborted) setLoading(false);
        }
    }, [kind, sort]);

    useEffect(() => {
        const controller = new AbortController();
        setQueue([]);
        void load(controller.signal);
        return () => controller.abort();
    }, [load]);

    function leave(target: AdminReview, wasSkipped: boolean) {
        handled.current.add(target.id);
        setPast(current => [...current, {review: target, skipped: wasSkipped}]);
        setQueue(current => current.filter(item => item.id !== target.id));
        choice.cancel();
        if (queue.length <= 1) void load();
    }

    function bringBack(target: AdminReview) {
        handled.current.delete(target.id);
        setPast(current => current.filter(item => item.review.id !== target.id));
        setQueue(current => [target, ...current.filter(item => item.id !== target.id)]);
        choice.cancel();
    }

    // Decisions made here and in the details panel arrive the same way.
    useChanges(change => {
        if (change.kind === "reply") {
            const {reply} = change;
            setQueue(current => current.map(item => item.id !== reply.review_id ? item : {...item, replies: item.replies.map(old => old.id === reply.id ? reply : old)}));
        }
        if (change.kind !== "review") return;
        const {review: changed} = change;
        const listed = queue.some(item => item.id === changed.id);
        if (!config.needsDecision(changed)) {
            if (listed) leave(changed, false);
        } else if (listed) {
            setQueue(current => current.map(item => item.id === changed.id ? changed : item));
        } else if (past.some(item => item.review.id === changed.id)) {
            bringBack(changed);
        }
    });

    // One request at a time, so a held-down key can't decide on the next review.
    async function run(task: () => Promise<{ review: AdminReview }>) {
        if (busyRef.current) return;
        busyRef.current = true;
        setBusy(true);
        setError("");
        try {
            announce({kind: "review", review: (await task()).review});
        } catch (err) {
            setError(errorMessage(err));
        } finally {
            busyRef.current = false;
            setBusy(false);
        }
    }

    const decide = (visible: boolean, reasonCode?: string) => {
        if (review) void run(() => setReviewVisibility(review.id, {visible, reason_code: reasonCode}));
    };
    const choice = useReasonChoice(reasons, code => decide(false, code));
    const startHiding = () => choice.start(suggestedReason(review.reports));
    const skip = () => {
        if (!busyRef.current) leave(review, true);
    };
    const undo = () => {
        const last = past[past.length - 1];
        if (!last || busyRef.current) return;
        if (last.skipped) bringBack(last.review);
        else void run(() => reopenReview(last.review.id));
    };
    const reviewSkipped = () => {
        past.forEach(item => item.skipped && handled.current.delete(item.review.id));
        setPast(current => current.filter(item => !item.skipped));
        void load();
    };
    const siteUrl = review && publicSiteUrl(`/professor/${encodeURIComponent(review.professor_email)}`);

    // Start each review at the top, and drop the focus from the last clicked button so
    // Space or Enter can't press it again on the next one.
    useEffect(() => {
        contentRef.current?.scrollTo({top: 0});
        if (window.matchMedia("(max-width: 860px)").matches) contentRef.current?.scrollIntoView({block: "start"});
        if (document.activeElement instanceof HTMLElement && document.activeElement.closest("[data-queue]")) document.activeElement.blur();
    }, [review?.id]);

    useQueueKeys((key, event) => {
        if (review && choice.open) {
            if (key === "z" && !event.repeat) {
                choice.cancel();
                return true;
            }
            return choice.onKey(key, event.repeat);
        }
        if (!review) {
            if (event.repeat || loading) return false;
            if (key === "z") undo();
            else if (key === "Enter" && skipped > 0) reviewSkipped();
            else if (key === "Enter") void load();
            else return false;
            return true;
        }
        if (scrollWithKey(contentRef.current, event)) return true;
        if (event.repeat) return false;
        if (key === "a") decide(true);
        else if (key === "r") startHiding();
        else if (key === "s") skip();
        else if (key === "z") undo();
        else if (key === "d") details.open("review", review.id);
        else if (key === "o") window.open(siteUrl, "_blank", "noopener");
        else return false;
        return true;
    });

    const undoButton = <Button disabled={busy || past.length === 0} data-undo type="button" variant="ghost" onClick={undo}><Undo2 size={16}/> Undo <Key>Z</Key></Button>;

    const header = (
        <header className={styles.top}>
            <h1>{config.title}</h1>
            <Select aria-label="Order" options={config.sorts} value={sort} onValue={value => setSort(value === config.sorts[0].value ? "" : value)}/>
        </header>
    );

    if (!review) {
        if (loading) {
            return (
                <div className={queueStyles.queue}>
                    <div className={queueStyles.content}><div className={styles.inner}>{header}<Loading boxes={4}/></div></div>
                    <div className={queueStyles.side}><Loading boxes={4} shape="buttons"/></div>
                </div>
            );
        }
        const [title, text] = error ? ["The reviews could not be loaded", error] : skipped > 0 ? ["Only skipped reviews are left", "Look at them again, or come back later."] : config.empty;
        return (
            <div className={queueStyles.done} data-queue>
                <Empty
                    alert={Boolean(error)}
                    actions={(
                        <>
                            {skipped > 0 && <Button type="button" onClick={reviewSkipped}>Review {formatNumber(skipped)} skipped <Key>Enter</Key></Button>}
                            <Button type="button" variant="outline" onClick={() => void load()}><RefreshCw size={16}/> Check again {skipped === 0 && <Key>Enter</Key>}</Button>
                            {past.length > 0 && undoButton}
                        </>
                    )}
                    title={title}
                >
                    {text}
                </Empty>
            </div>
        );
    }

    return (
        <div className={queueStyles.queue} data-queue>
            <div className={queueStyles.content} ref={contentRef}>
                <div className={styles.inner}>
                    {header}

                    <article aria-live="polite" className={styles.review} key={review.id}>
                        <div className={styles.about}>
                            <h2><DetailsLink dir="auto" id={review.professor_email} type="professor">{review.professor_name}</DetailsLink></h2>
                            {review.professor_university && <span>{review.professor_university}</span>}
                            <span>{timeAgo(review.created_at)}</span>
                            {kind === "reported" && !review.visible && <StatusBadge status={reviewStatus(review)}/>}
                        </div>
                        {review.reports.some(report => !report.resolved) && <GroupedReports reports={review.reports}/>}
                        <WrittenText className={styles.text} text={review.text}/>
                        <ReviewMedia review={review}/>
                        <ReviewFacts review={review}/>
                    </article>

                    {review.replies.length > 0 && (
                        <section className={styles.section}>
                            <h3>{count(review.replies.length, "reply", "replies")}</h3>
                            {review.replies.map(reply => (
                                <button className={styles.reply} key={reply.id} type="button" onClick={() => details.open("reply", reply.id)}>
                                    <div>{reply.author ?? "Student"} · {timeAgo(reply.created_at)}{!reply.visible && <Badge variant="danger">Hidden</Badge>}</div>
                                    <WrittenText clamp text={reply.text}/>
                                </button>
                            ))}
                        </section>
                    )}
                    <section className={styles.section}>
                        <h3>Written by</h3>
                        <Identity author={review}/>
                    </section>
                    {review.action_history.length > 0 && <section className={styles.section}><h3>Earlier decisions</h3><DecisionHistory actions={review.action_history}/></section>}
                </div>
            </div>

            <aside aria-label="Decision" className={queueStyles.side}>
                {error && <ErrorNotice>{error}</ErrorNotice>}
                {choice.open ? (
                    <ReasonPicker busy={busy} reasons={reasons} selected={choice.selected} title={config.why} onCancel={choice.cancel} onPick={code => decide(false, code)}/>
                ) : (
                    <>
                        <div className={queueStyles.actions}>
                            <Button disabled={busy} type="button" onClick={() => decide(true)}><Check size={16}/> {review.visible ? config.keep : "Make public"} <Key>A</Key></Button>
                            <Button disabled={busy} type="button" variant="destructive" onClick={startHiding}><EyeOff size={16}/> {review.visible ? config.hide : "Keep hidden"} <Key>R</Key></Button>
                            <Button disabled={busy} type="button" variant="outline" onClick={skip}><SkipForward size={16}/> Skip <Key>S</Key></Button>
                            {undoButton}
                        </div>
                        <div className={queueStyles.actions}>
                            <Button type="button" variant="ghost" onClick={() => details.open("review", review.id)}><PanelRight size={16}/> Details <Key>D</Key></Button>
                            <Button asChild variant="ghost"><a href={siteUrl} rel="noreferrer" target="_blank"><ExternalLink size={16}/> Professor’s page <Key>O</Key></a></Button>
                        </div>
                    </>
                )}
                <p className={queueStyles.progress}>
                    {waiting !== undefined && `${formatNumber(waiting)} waiting`}
                    {past.length > skipped && ` · ${formatNumber(past.length - skipped)} decided`}
                    {skipped > 0 && ` · ${formatNumber(skipped)} skipped`}
                </p>
            </aside>
        </div>
    );
}

/** Reports for the same thing are shown once, with everything that was typed. */
function GroupedReports({reports}: { reports: AdminReviewReport[] }) {
    const groups = new Map<string, AdminReviewReport[]>();
    for (const report of reports) {
        if (report.resolved) continue;
        const {category} = parseReport(report.reason);
        groups.set(category, [...groups.get(category) ?? [], report]);
    }
    const sorted = [...groups].sort(([, a], [, b]) => b.length - a.length);
    return (
        <div className={styles.reports}>
            <strong>Reported {count(sorted.reduce((sum, [, list]) => sum + list.length, 0), "time")}</strong>
            <ul>
                {sorted.map(([category, list]) => (
                    <li key={category}>
                        <bdi>{category}</bdi><span>{list.length > 1 && `${list.length} reports, last `}{timeAgo(list.map(report => report.created_at).sort().reverse()[0])}</span>
                        {list.map(report => ({id: report.id, details: parseReport(report.reason).details})).filter(item => item.details).map(item => <p dir="auto" key={item.id}>{item.details}</p>)}
                    </li>
                ))}
            </ul>
        </div>
    );
}

/** The reason that fits what most students reported. */
function suggestedReason(reports: AdminReviewReport[]) {
    const votes = new Map<string, number>();
    for (const report of reports) {
        const {reasonCode} = parseReport(report.reason);
        if (!report.resolved && reasonCode) votes.set(reasonCode, (votes.get(reasonCode) ?? 0) + 1);
    }
    return [...votes].sort((a, b) => b[1] - a[1])[0]?.[0];
}
