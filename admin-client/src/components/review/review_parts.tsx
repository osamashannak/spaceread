import type {ReactNode} from "react";
import {BadgeCheck, GraduationCap, Star, ThumbsDown, ThumbsUp} from "lucide-react";
import {DetailsLink} from "@/components/details/details_context";
import {Badge} from "@/components/ui/badge";
import {ZoomImage} from "@/components/ui/zoom_image";
import {useAdminData} from "@/layouts/admin_data";
import type {AdminReplyReport, AdminReview, AdminReviewReport, AdminSender} from "@/lib/admin_api";
import {count, deviceName, formatExactTime, formatNumber, timeAgo} from "@/lib/format";
import {type Status, parseReport} from "@/lib/labels";
import {cn} from "@/lib/utils";
import styles from "./review.module.scss";

export function Stars({score, size = 15}: { score: number; size?: number }) {
    return (
        <span aria-label={`${score} out of 5`} className={styles.stars} role="img">
            {[1, 2, 3, 4, 5].map(value => <Star data-off={value > score || undefined} key={value} size={size} strokeWidth={2}/>)}
        </span>
    );
}

export function StatusBadge({status}: { status: Status }) {
    return <Badge variant={status.tone}>{status.label}</Badge>;
}

/** What the student wrote, in its own direction whichever language it is in. */
export function WrittenText({text, clamp, className}: { text: string; clamp?: boolean; className?: string }) {
    if (!text.trim()) return <p className={cn(styles.empty, className)}>No text</p>;
    return <p className={cn(styles.text, clamp && styles.clamped, className)} dir="auto">{text}</p>;
}

export function ReviewFacts({review, children}: { review: AdminReview; children?: ReactNode }) {
    return (
        <div className={styles.facts}>
            <Stars score={review.score}/>
            <span>{review.positive ? "Recommends" : "Doesn’t recommend"}</span>
            {review.course_taken && <span>{review.course_taken}</span>}
            {review.grade_received && <span>Grade {review.grade_received}</span>}
            {review.student_verified && <span><BadgeCheck aria-hidden="true" size={14}/> Verified student</span>}
            {review.uaeu_origin && <span><GraduationCap aria-hidden="true" size={15}/> From campus</span>}
            {review.like_count > 0 && <span><ThumbsUp aria-label="Likes" size={13}/> {formatNumber(review.like_count)}</span>}
            {review.dislike_count > 0 && <span><ThumbsDown aria-label="Dislikes" size={13}/> {formatNumber(review.dislike_count)}</span>}
            {children}
        </div>
    );
}

export function ReviewMedia({review, small}: { review: Pick<AdminReview, "attachment" | "gif">; small?: boolean }) {
    const {attachment, gif} = review;
    const src = attachment?.url ?? gif;
    if (!src) return null;
    return (
        <ZoomImage
            alt={attachment ? "Photo" : "GIF"}
            className={cn(styles.media, small && styles.small)}
            height={attachment?.height}
            loading="lazy"
            referrerPolicy="no-referrer"
            src={src}
            width={attachment?.width}
        >
            {attachment && !attachment.visible && <span><Badge variant="danger">{small ? "Hidden" : "Photo hidden"}</Badge></span>}
        </ZoomImage>
    );
}

export function ReportList({reports}: { reports: (AdminReviewReport | AdminReplyReport)[] }) {
    // Open ones first. The server returns each part from newest to oldest.
    const sorted = [...reports].sort((a, b) => Number(a.resolved) - Number(b.resolved));
    return (
        <ul className={styles.reports}>
            {sorted.map(report => {
                const {category, details} = parseReport(report.reason);
                return (
                    <li data-closed={report.resolved || undefined} key={report.id}>
                        <strong dir="auto">{category}</strong>
                        {report.resolved ? <span className={styles.closed}>Closed</span> : <time dateTime={report.created_at}>{timeAgo(report.created_at)}</time>}
                        {details && <p dir="auto">{details}</p>}
                        <SentFrom author={report}/>
                    </li>
                );
            })}
        </ul>
    );
}

type Author = AdminSender & { session_id?: string; user_id?: string; created_at?: string; thumbmark_fingerprint?: string; creep_fingerprint?: string };

/** Who sent something, as far as SpaceRead can tell. Most students have no account. */
export function Identity({author}: { author: Author }) {
    const fingerprint = author.thumbmark_fingerprint ?? author.creep_fingerprint;
    return (
        <dl className={styles.identity}>
            {author.user_id && <><dt>Account</dt><dd><DetailsLink id={author.user_id} type="user">Open account</DetailsLink></dd></>}
            {author.session_id && <><dt>Visitor</dt><dd><DetailsLink id={author.session_id} type="session">Everything they sent</DetailsLink></dd></>}
            {author.created_at && <><dt>Sent</dt><dd>{formatExactTime(author.created_at).map(time => <span key={time}>{time}</span>)}</dd></>}
            {author.ip_address && (
                <>
                    <dt>{author.ip_from === "submission" ? "Address when sent" : "Address at first visit"}</dt>
                    <dd><IpLink address={author.ip_address}/><AddressNotes firstVisit={author.ip_from !== "submission"} unchecked={!author.ip_checked}/></dd>
                </>
            )}
            {author.user_agent && (
                <><dt>{author.user_agent_from === "submission" ? "Device when sent" : "Device at first visit"}</dt><dd title={author.user_agent}>{deviceName(author.user_agent)}</dd></>
            )}
            {fingerprint && <><dt>Browser</dt><dd><Fingerprint value={fingerprint}/></dd></>}
        </dl>
    );
}

/** What to know before relying on an address. */
export function AddressNotes({firstVisit, unchecked}: { firstVisit?: boolean; unchecked: boolean }) {
    return (
        <>
            {firstVisit && <small>May be someone else, if they shared the browser or changed network since</small>}
            {unchecked && <small>Unreliable: at that time, senders could fake their address</small>}
        </>
    );
}

/** Closed at first, for lists where who sent it rarely matters. */
export function SentFrom({author, label = "Sent from"}: { author: Author; label?: string }) {
    return <details className={styles.sentFrom}><summary>{label}</summary><Identity author={author}/></details>;
}

export function IpLink({address}: { address: string }) {
    const {showIdentities} = useAdminData();
    const plain = plainAddress(address);
    return <DetailsLink id={plain} type="ip">{showIdentities ? plain : maskAddress(plain)}</DetailsLink>;
}

export function Fingerprint({value}: { value: string }) {
    const {showIdentities} = useAdminData();
    return <>{showIdentities || value.length <= 12 ? value : `${value.slice(0, 6)}…`}</>;
}

export function plainAddress(address: string) {
    return address.replace(/\/(32|128)$/, "");
}

export function maskAddress(address: string) {
    const parts = address.split(".");
    return parts.length === 4 ? `${parts[0]}.${parts[1]}.•.•` : `${address.split(":").slice(0, 2).join(":")}:•`;
}

export function reportSummary(reports: AdminReviewReport[]) {
    const open = reports.filter(report => !report.resolved);
    return open.length > 0 ? count(open.length, "open report") : "";
}
