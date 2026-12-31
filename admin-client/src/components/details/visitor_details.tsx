import {type ReactNode, useState} from "react";
import {ThumbsDown, ThumbsUp, Trash2} from "lucide-react";
import {useDetails} from "@/components/details/details_context";
import {PanelFrame} from "@/components/details/details_panel";
import {EraseAccountDialog} from "@/components/details/erase_account_dialog";
import {Row, Section, detailsStyles as styles} from "@/components/details/parts";
import {useLoaded} from "@/components/details/use_loaded";
import {AddressNotes, IpLink, Stars, StatusBadge, WrittenText, maskAddress, plainAddress} from "@/components/review/review_parts";
import {Badge} from "@/components/ui/badge";
import {Button} from "@/components/ui/button";
import {useAdminData} from "@/layouts/admin_data";
import {type AdminEntityActivity, type AdminEntitySession, type AdminEntityStats, getAdminIPDetail, getAdminSessionDetail, getAdminUserDetail} from "@/lib/admin_api";
import {useChanges} from "@/lib/changes";
import {count, deviceName, formatDate, formatDateTime, formatNumber} from "@/lib/format";
import {fileStatus, parseReport, reviewStatus} from "@/lib/labels";

export function SessionDetails({id}: { id: string }) {
    const {data, error, reload} = useLoaded(signal => getAdminSessionDetail(id, signal));
    useChanges(reload);
    const {open} = useDetails();
    if (!data) return <PanelFrame state={{error, reload}} title="Visitor"/>;
    const {session, activity, stats} = data;
    return (
        <PanelFrame identities subtitle={session.created_at && `First visit ${formatDateTime(session.created_at)}`} title={deviceName(session.user_agent)}>
            <Numbers activity={activity} stats={stats}/>
            <Section title="About this visitor">
                <ul className={styles.rows}>
                    <li><Row title="Address at first visit"><p><IpLink address={session.ip_address}/></p><p><AddressNotes unchecked={!session.ip_checked}/></p></Row></li>
                    {session.user_id && <li><Row title="Signed in to an account" onOpen={() => open("user", session.user_id!)}/></li>}
                    {session.user_agent && <li><Row title="Browser"><p>{session.user_agent}</p></Row></li>}
                </ul>
            </Section>
            <Activity activity={activity}/>
            <p className={styles.hint}>Visitor ID {session.id}</p>
        </PanelFrame>
    );
}

export function UserDetails({id}: { id: string }) {
    const {data, error, reload} = useLoaded(signal => getAdminUserDetail(id, signal));
    const [erasing, setErasing] = useState(false);
    useChanges(reload);
    if (!data) return <PanelFrame state={{error, reload}} title="Account"/>;
    const {user} = data;
    return (
        <PanelFrame identities subtitle={user.email} title={user.username}>
            <div className={styles.badges}>
                {user.role === "admin" && <Badge variant="info">Admin</Badge>}
                <Badge variant={user.status === "active" ? "success" : "warning"}>{user.status === "active" ? "Active" : user.status}</Badge>
                <span>Joined {formatDate(user.created_at)}</span>
                {user.last_login_at && <span>Last signed in {formatDate(user.last_login_at)}</span>}
            </div>
            <Numbers activity={data.activity} stats={data.stats}/>
            <Sessions sessions={data.sessions}/>
            <Activity activity={data.activity}/>
            {user.role !== "admin" && (
                <div className={styles.buttons}><Button size="sm" type="button" variant="outline" onClick={() => setErasing(true)}><Trash2 size={15}/> Erase account</Button></div>
            )}
            {erasing && <EraseAccountDialog user={user} onClose={() => setErasing(false)}/>}
            <p className={styles.hint}>Account ID {user.id}</p>
        </PanelFrame>
    );
}

export function IpDetails({address}: { address: string }) {
    const {data, error, reload} = useLoaded(signal => getAdminIPDetail(address, signal));
    const {showIdentities} = useAdminData();
    useChanges(reload);
    const plain = plainAddress(address);
    const title = showIdentities ? plain : maskAddress(plain);
    if (!data) return <PanelFrame identities state={{error, reload}} title={title}/>;
    return (
        <PanelFrame identities subtitle="People on the same Wi-Fi or phone network can share an address" title={title}>
            <Numbers activity={data.activity} stats={data.stats}/>
            <Sessions sessions={data.sessions}/>
            <Activity activity={data.activity}/>
        </PanelFrame>
    );
}

function Numbers({stats, activity}: { stats: AdminEntityStats; activity: AdminEntityActivity }) {
    return (
        <div className={styles.numbers}>
            <div><strong>{formatNumber(activity.reviews.length)}</strong><span>recent reviews</span></div>
            <div><strong>{formatNumber(stats.hidden_content_count)}</strong><span>hidden</span></div>
            <div><strong>{formatNumber(stats.open_report_count)}</strong><span>open reports</span></div>
        </div>
    );
}

function Sessions({sessions}: { sessions: AdminEntitySession[] }) {
    const {open} = useDetails();
    if (sessions.length === 0) return null;
    return (
        <Section title="Visitors" total={sessions.length}>
            <ul className={styles.rows}>
                {sessions.map(session => <li key={session.id}><Row time={session.created_at} title={deviceName(session.user_agent)} onOpen={() => open("session", session.id)}/></li>)}
            </ul>
        </Section>
    );
}

/** Up to 30 of the newest things of each kind. */
function Activity({activity}: { activity: AdminEntityActivity }) {
    const {open} = useDetails();
    const {reviews, replies, reports, ratings, professor_requests: requests, course_files: files} = activity;
    const sections: [string, number, ReactNode][] = [
        ["Reviews", reviews.length, reviews.map(review => (
            <li key={review.id}>
                <Row badge={<><Stars score={review.score} size={13}/><StatusBadge status={reviewStatus(review)}/>{review.open_report_count > 0 && <Badge variant="warning">{count(review.open_report_count, "report")}</Badge>}</>} time={review.created_at} title={review.professor_name} onOpen={() => open("review", review.id)}>
                    <WrittenText clamp text={review.text}/>
                </Row>
            </li>
        ))],
        ["Replies", replies.length, replies.map(reply => (
            <li key={reply.id}>
                <Row badge={!reply.visible && <Badge variant="danger">Hidden</Badge>} time={reply.created_at} title={`On a review of ${reply.professor_name}`} onOpen={() => open("reply", reply.id)}>
                    <WrittenText clamp text={reply.text}/>
                </Row>
            </li>
        ))],
        ["Files", files.length, files.map(file => (
            <li key={file.id}><Row badge={<StatusBadge status={fileStatus(file)}/>} time={file.created_at} title={file.name} onOpen={() => open("file", file.id)}><p>{file.course_tag}</p></Row></li>
        ))],
        ["Reports they sent", reports.length, reports.map(report => (
            <li key={report.id}>
                <Row badge={report.resolved && <Badge>Closed</Badge>} time={report.created_at} title={parseReport(report.reason).category} onOpen={() => report.reply_id ? open("reply", report.reply_id) : open("review", report.review_id)}>
                    <WrittenText clamp text={report.review_text}/>
                </Row>
            </li>
        ))],
        ["Votes", ratings.length, ratings.map(rating => (
            <li key={`${rating.review_id}:${rating.session_id}`}>
                <Row
                    badge={rating.value === "like" ? <ThumbsUp aria-label="Liked" size={14}/> : <ThumbsDown aria-label="Disliked" size={14}/>}
                    time={rating.created_at}
                    title={`Review of ${rating.professor_name}`}
                    onOpen={() => open("review", rating.review_id)}
                />
            </li>
        ))],
        ["Professor requests", requests.length, requests.map(request => (
            <li key={request.id}><Row badge={request.status === "pending" && <Badge variant="info">Waiting</Badge>} time={request.created_at} title={request.professor_name}><p>{request.university}</p></Row></li>
        ))],
    ];
    const shown = sections.filter(([, total]) => total > 0);
    if (shown.length === 0) return <p className={styles.hint}>Nothing sent from here.</p>;
    return shown.map(([title, total, rows]) => <Section key={title} title={title} total={total}><ul className={styles.rows}>{rows}</ul></Section>);
}
