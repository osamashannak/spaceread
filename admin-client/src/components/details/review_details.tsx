import {type ReactNode, useState} from "react";
import {Check, ExternalLink, EyeOff, Pin, PinOff, Trash2, Undo2} from "lucide-react";
import {useDetails} from "@/components/details/details_context";
import {PanelDecision, PanelFrame} from "@/components/details/details_panel";
import {DecisionHistory} from "@/components/details/history";
import {Row, Section, detailsStyles as styles} from "@/components/details/parts";
import {useLoaded} from "@/components/details/use_loaded";
import {InlineReasonPicker} from "@/components/queue/reason_picker";
import {DeletePhotosDialog} from "@/components/review/delete_photos_dialog";
import {Identity, ReportList, ReviewFacts, ReviewMedia, SentFrom, StatusBadge, WrittenText} from "@/components/review/review_parts";
import {useDecisions} from "@/components/review/use_decisions";
import {Badge} from "@/components/ui/badge";
import {Button} from "@/components/ui/button";
import {ErrorNotice} from "@/components/ui/page";
import {useToast} from "@/components/ui/toast";
import {useAdminData} from "@/layouts/admin_data";
import {type AdminReview, getAdminReview, getAdminReviewReply, pinReview, setReviewAttachmentVisibility} from "@/lib/admin_api";
import {announce, useChanges} from "@/lib/changes";
import {count, errorMessage, formatDateTime} from "@/lib/format";
import {isHeld, isUnchecked, reviewStatus} from "@/lib/labels";
import {publicSiteUrl} from "@/lib/public_site";

export function ReviewDetails({id}: { id: string }) {
    const {data: review, setData, error, reload} = useLoaded(async signal => (await getAdminReview(id, signal)).review);
    const {open} = useDetails();
    useChanges(change => {
        if (change.kind === "review" && change.review.id === id) setData(change.review);
        if (change.kind === "reply" && change.reply.review_id === id) reload();
    });

    if (!review) return <PanelFrame state={{error, reload}} title="Review"/>;
    return (
        <>
            <PanelFrame actions={<SiteLink email={review.professor_email}/>} identities subtitle={review.professor_university} title={review.professor_name}>
                <div className={styles.lead}>
                    <div className={styles.badges}>
                        <StatusBadge status={reviewStatus(review)}/>
                        {review.pinned && <Badge variant="info">Pinned</Badge>}
                        <span>{formatDateTime(review.created_at)}</span>
                    </div>
                    <WrittenText className={styles.leadText} text={review.text}/>
                    <ReviewMedia review={review}/>
                    <ReviewFacts review={review}/>
                    {review.attachment && <PhotoActions review={review} onOutdated={reload}/>}
                    {(review.pinned || (review.visible && !review.deleted_at)) && <PinAction review={review}/>}
                    {review.moderation_note && <p className={styles.hint} dir="auto">Note: {review.moderation_note}</p>}
                </div>
                {review.reports.length > 0 && <Section title="Reports" total={review.reports.length}><ReportList reports={review.reports}/></Section>}
                <Section title="Written by"><Identity author={review}/>{review.attachment && <SentFrom author={review.attachment} label="Photo sent from"/>}</Section>
                {review.replies.length > 0 && (
                    <Section title="Replies" total={review.replies.length}>
                        <ul className={styles.rows}>
                            {review.replies.map(reply => (
                                <li key={reply.id}>
                                    <Row
                                        badge={reply.deleted_at ? <Badge>Deleted</Badge> : !reply.visible ? <Badge variant="danger">Hidden</Badge>
                                            : Boolean(reply.open_report_count) && <Badge variant="warning">{count(reply.open_report_count!, "report")}</Badge>}
                                        time={reply.created_at}
                                        title={reply.author ?? "Student"}
                                        onOpen={() => open("reply", reply.id)}
                                    >
                                        <WrittenText clamp text={reply.text}/>
                                    </Row>
                                </li>
                            ))}
                        </ul>
                    </Section>
                )}
                {review.action_history.length > 0 && <Section title="Earlier decisions"><DecisionHistory actions={review.action_history}/></Section>}
                <p className={styles.hint}>Review ID {review.id}</p>
            </PanelFrame>
            {!review.deleted_at && <ReviewDecision review={review}/>}
        </>
    );
}

function ReviewDecision({review}: { review: AdminReview }) {
    const {decideReview, undoReview} = useDecisions();
    const toast = useToast();
    const held = isHeld(review);
    const reported = review.reports.some(report => !report.resolved);
    // Decisions made before undo existed, or changed since, can't be undone.
    const undoable = review.action_history.some(action => action.created_at === review.reviewed_at && ["approve", "hide", "restore"].includes(action.action));

    return (
        <Decision
            hideLabel={held ? "Keep hidden" : "Hide"}
            canHide={review.visible || held || reported}
            onHide={reason => decideReview(review, false, reason)}
        >
            {run => (
                <>
                    {(!review.visible || reported || isUnchecked(review)) && (
                        <Button type="button" onClick={() => run(() => decideReview(review, true))}><Check size={16}/> {review.visible ? "Keep public" : "Make public"}</Button>
                    )}
                    {undoable && (
                        <Button type="button" variant="ghost" onClick={() => run(async () => {
                            await undoReview(review.id);
                            toast("Decision undone");
                        })}><Undo2 size={16}/> Undo last decision</Button>
                    )}
                </>
            )}
        </Decision>
    );
}

export function ReplyDetails({id}: { id: string }) {
    const {data, error, reload} = useLoaded(signal => getAdminReviewReply(id, signal));
    const {decideReply} = useDecisions();
    const {open} = useDetails();
    useChanges(change => {
        if (change.kind === "reply" && change.reply.id === id) reload();
    });

    if (!data) return <PanelFrame state={{error, reload}} title="Reply"/>;
    const {reply, parent_review: parent, reports = []} = data;
    const reported = reports.some(report => !report.resolved);
    return (
        <>
            <PanelFrame identities subtitle={`On a review of ${parent.professor_name}`} title={reply.author ? `Reply by ${reply.author}` : "Reply"}>
                <div className={styles.lead}>
                    <div className={styles.badges}>
                        <StatusBadge status={reviewStatus(reply.visible ? reply : {...reply, reviewed: true})}/>
                        {reply.op && <Badge variant="info">Wrote the review</Badge>}
                        <span>{formatDateTime(reply.created_at)}</span>
                    </div>
                    <WrittenText className={styles.leadText} text={reply.text}/>
                    <ReviewMedia review={reply}/>
                </div>
                {reports.length > 0 && <Section title="Reports" total={reports.length}><ReportList reports={reports}/></Section>}
                <Section title="The review">
                    <ul className={styles.rows}>
                        <li>
                            <Row badge={<StatusBadge status={reviewStatus(parent)}/>} time={parent.created_at} title={parent.professor_name} onOpen={() => open("review", parent.id)}>
                                <WrittenText clamp text={parent.text}/>
                            </Row>
                        </li>
                    </ul>
                </Section>
                <Section title="Written by"><Identity author={reply}/></Section>
                {data.action_history.length > 0 && <Section title="Earlier decisions"><DecisionHistory actions={data.action_history}/></Section>}
            </PanelFrame>
            {!reply.deleted_at && (
                <Decision canHide={reply.visible} hideLabel="Hide" onHide={reason => decideReply(reply, false, reason)}>
                    {run => (!reply.visible || reported) && (
                        <Button type="button" onClick={() => run(() => decideReply(reply, true))}><Check size={16}/> {reply.visible ? "Keep public" : "Make public"}</Button>
                    )}
                </Decision>
            )}
        </>
    );
}

/** The decision buttons at the bottom of the panel. Hiding asks for a reason first. */
export function Decision({hideLabel, canHide, reasons, onHide, children}: {
    hideLabel: string;
    canHide: boolean;
    reasons?: ReturnType<typeof useAdminData>["reasons"];
    onHide: (reason: string) => Promise<unknown>;
    children: (run: (task: () => Promise<unknown>) => void) => ReactNode;
}) {
    const data = useAdminData();
    const [choosing, setChoosing] = useState(false);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");

    function run(task: () => Promise<unknown>) {
        if (busy) return;
        setBusy(true);
        setError("");
        task()
            .then(() => setChoosing(false))
            .catch((err: unknown) => setError(errorMessage(err)))
            .finally(() => setBusy(false));
    }

    return (
        <PanelDecision>
            {error && <ErrorNotice>{error}</ErrorNotice>}
            {choosing ? (
                <InlineReasonPicker busy={busy} reasons={reasons ?? data.reasons} title="Why?" onCancel={() => setChoosing(false)} onPick={code => run(() => onHide(code))}/>
            ) : (
                <fieldset className={styles.buttons} disabled={busy} style={{border: 0}}>
                    {children(run)}
                    {canHide && <Button type="button" variant="destructive" onClick={() => setChoosing(true)}><EyeOff size={16}/> {hideLabel}</Button>}
                </fieldset>
            )}
        </PanelDecision>
    );
}

function PhotoActions({review, onOutdated}: { review: AdminReview; onOutdated: () => void }) {
    const toast = useToast();
    const photo = review.attachment!;
    const shown = photo.visible && review.visible && !review.deleted_at;
    const [busy, setBusy] = useState(false);
    const [deleting, setDeleting] = useState(false);
    const toggle = () => {
        setBusy(true);
        setReviewAttachmentVisibility(photo.id, {visible: !photo.visible, reason_code: photo.visible ? "unsafe_or_explicit_media" : undefined})
            .then(response => {
                announce({kind: "review", review: response.review});
                toast(photo.visible ? "Photo hidden. The review is unchanged." : "Photo is public now");
            })
            .catch((err: unknown) => toast(errorMessage(err)))
            .finally(() => setBusy(false));
    };
    return (
        <div className={styles.buttons}>
            <Button disabled={busy} size="sm" type="button" variant="outline" onClick={toggle}>{photo.visible ? "Hide only the photo" : "Make the photo public"}</Button>
            {!shown && <Button disabled={busy} size="sm" type="button" variant="outline" onClick={() => setDeleting(true)}><Trash2 size={15}/> Delete photo permanently</Button>}
            {deleting && (
                <DeletePhotosDialog
                    photos={[{id: photo.id, created_at: photo.created_at, review_id: review.id}]}
                    onClose={() => setDeleting(false)}
                    onDeleted={ids => ids.length > 0 && announce({kind: "review", review: {...review, attachment: undefined}})}
                    onOutdated={onOutdated}
                />
            )}
        </div>
    );
}

function PinAction({review}: { review: AdminReview }) {
    const toast = useToast();
    const [busy, setBusy] = useState(false);
    const toggle = () => {
        setBusy(true);
        pinReview(review.id, !review.pinned)
            .then(response => {
                announce({kind: "review", review: response.review});
                toast(review.pinned ? "Review unpinned" : "Pinned to the top of the professor's page");
            })
            .catch((err: unknown) => toast(errorMessage(err)))
            .finally(() => setBusy(false));
    };
    return (
        <div className={styles.buttons}>
            <Button disabled={busy} size="sm" title="Only one review can be pinned on each page" type="button" variant="outline" onClick={toggle}>
                {review.pinned ? <><PinOff size={15}/> Unpin</> : <><Pin size={15}/> Pin to the top</>}
            </Button>
        </div>
    );
}

export function SiteLink({email}: { email: string }) {
    return (
        <Button asChild aria-label="Open the professor's page" size="icon" title="Open the professor's page" variant="ghost">
            <a href={publicSiteUrl(`/professor/${encodeURIComponent(email)}`)} rel="noreferrer" target="_blank"><ExternalLink size={18}/></a>
        </Button>
    );
}
