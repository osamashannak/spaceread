import {DetailsLink} from "@/components/details/details_context";
import {useAdminData} from "@/layouts/admin_data";
import type {AdminActivityEntry} from "@/lib/admin_api";
import {count, formatNumber, formatTime, timeAgo} from "@/lib/format";
import {describeAction, isUndo, targetPanels} from "@/lib/labels";
import {cn} from "@/lib/utils";
import styles from "./activity_list.module.scss";

/** What admins decided. Everything one decision changed is one entry. */
export function ActivityList({entries, relative}: { entries: AdminActivityEntry[]; relative?: boolean }) {
    const {user} = useAdminData();
    return (
        <ul className={cn(styles.list, relative && styles.relative)}>
            {entries.map(entry => {
                const panel = targetPanels[entry.target_type];
                // One professor is often requested many times, and naming them once is enough.
                const targets = entry.targets.filter((target, index) => entry.target_type !== "professor_request" ||
                    entry.targets.findIndex(({title, text}) => title === target.title && text === target.text) === index);
                const notes = [
                    // Only worth saying when it was somebody else.
                    entry.actor && entry.actor !== user.username && `by ${entry.actor}`,
                    entry.reason_label ?? entry.reason_code,
                    entry.report_count > 0 && `${count(entry.report_count, "report")} closed`,
                    !isUndo(entry) && entry.note,
                ].filter(Boolean);
                return (
                    <li key={entry.id}>
                        <time dateTime={entry.created_at}>{relative ? timeAgo(entry.created_at) : formatTime(entry.created_at)}</time>
                        <div>
                            <span className={styles.what}>{describeAction(entry, entry.count)}</span>
                            {targets.map(target => (
                                <div className={styles.target} key={target.id}>
                                    {panel ? <DetailsLink dir="auto" id={target.id} type={panel}>{target.title || target.id}</DetailsLink> : <bdi>{target.title || target.id}</bdi>}
                                    {target.text && <span dir="auto">{target.text}</span>}
                                </div>
                            ))}
                            {entry.count > entry.targets.length && entry.target_type !== "review_rating" && <span className={styles.more}>and {formatNumber(entry.count - targets.length)} more</span>}
                            {notes.length > 0 && <span className={styles.more} dir="auto">{notes.join(" · ")}</span>}
                        </div>
                    </li>
                );
            })}
        </ul>
    );
}
