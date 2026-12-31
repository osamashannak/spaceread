import type {ReactNode} from "react";
import {Link} from "react-router-dom";
import {ArrowRight} from "lucide-react";
import {ActivityList} from "@/components/activity/activity_list";
import {useLoaded} from "@/components/details/use_loaded";
import {Button} from "@/components/ui/button";
import {Blank, Empty, Loading, Page} from "@/components/ui/page";
import {type AdminOverview, type AdminOverviewActivity, type AdminQueueCounts, getAdminOverview, listAdminActivity} from "@/lib/admin_api";
import {useAdminData} from "@/layouts/admin_data";
import {useChanges} from "@/lib/changes";
import {age, count, formatNumber, timeAgo} from "@/lib/format";
import {keptScroll} from "@/lib/scroll_memory";
import styles from "./home.module.scss";

const queues: { key: keyof AdminQueueCounts; to: string; label: string }[] = [
    {key: "reported_reviews", to: "/reviews/reported", label: "Reported reviews"},
    {key: "reported_replies", to: "/replies?show=reported", label: "Reported replies"},
    {key: "held_reviews", to: "/reviews/held", label: "Held by the filter"},
    {key: "course_files", to: "/files/review", label: "Files to review"},
    {key: "professor_requests", to: "/requests", label: "Professor requests"},
];

const weekly: { key: keyof AdminOverviewActivity; label: string }[] = [
    {key: "reviews", label: "Reviews"},
    {key: "replies", label: "Replies"},
    {key: "reports", label: "Reports"},
    {key: "course_files", label: "Files"},
    {key: "professor_requests", label: "Professor requests"},
];

export function HomePage() {
    const {data, error, reload} = useLoaded(async signal => {
        const [overview, activity] = await Promise.all([getAdminOverview(signal), listAdminActivity({limit: 6}, signal)]);
        return {overview, entries: activity.entries};
    });
    useChanges(reload);
    const {counts} = useAdminData();

    return (
        <Page title="Home">
            {!data && error ? <Empty alert actions={<Button type="button" variant="outline" onClick={reload}>Try again</Button>} title="This could not be loaded">{error}</Empty> : (
                <>
                    <nav aria-label="Waiting for a decision" className={styles.queues}>
                        {queues.map(({key, to, label}) => {
                            const waiting = data?.overview.queues[key] ?? counts?.[key];
                            const oldest = data?.overview.oldest[key];
                            return (
                                <Link className={styles.queue} data-empty={waiting === 0 || undefined} key={key} to={to}>
                                    <span>{label}<ArrowRight aria-hidden="true" size={17}/></span>
                                    <strong>{waiting === undefined ? <Blank width="1.6em"/> : formatNumber(waiting)}</strong>
                                    <small>{!data ? <Blank width="150px"/> : waiting === 0 ? "Nothing waiting" : oldest && `Oldest has waited ${age(oldest)}`}</small>
                                </Link>
                            );
                        })}
                    </nav>
                    <div className={styles.columns} style={{minHeight: data ? undefined : keptScroll() + window.innerHeight}}>
                        <div>
                            <Section link={<Link to="/activity">Activity log</Link>} title="Latest decisions">
                                {!data ? <Loading boxes={6} shape="activity"/> : data.entries.length > 0 ? <ActivityList entries={data.entries} relative/> : <Empty title="No decisions yet"/>}
                            </Section>
                        </div>
                        <div>
                            <Section link={<Link to="/statistics">Statistics</Link>} title="Last 7 days">
                                <dl className={styles.rows}>
                                    {weekly.map(({key, label}) => (
                                        <div key={key}>
                                            <dt>{label}</dt>
                                            <dd>{data ? <><strong>{formatNumber(data.overview.last_week[key])}</strong><span>{formatNumber(data.overview.week_prior[key])} the week before</span></> : <Blank width="140px"/>}</dd>
                                        </div>
                                    ))}
                                </dl>
                            </Section>
                            <Section title="Files and schedules">{data ? <Health overview={data.overview}/> : <ul className={styles.rows}>{[1, 2, 3].map(row => <li key={row}><Blank width="170px"/><Blank width="120px"/></li>)}</ul>}</Section>
                        </div>
                    </div>
                </>
            )}
        </Page>
    );
}

function Section({title, link, children}: { title: string; link?: ReactNode; children: ReactNode }) {
    return <section className={styles.section}><header><h2>{title}</h2>{link}</header>{children}</section>;
}

/** Whether the jobs that run by themselves are keeping up. */
function Health({overview: {files, schedules}}: { overview: AdminOverview }) {
    // Files are scanned every day, so two days without a scan means it stopped.
    const stopped = files.waiting_for_scan > 0 && (!files.last_scan_at || Date.now() - Date.parse(files.last_scan_at) > 2 * 86_400_000);
    return (
        <ul className={styles.rows}>
            <li>
                <Link to="/files?show=waiting">{count(files.waiting_for_scan, "file")} waiting for the scan</Link>
                <span className={styles.value} data-tone={stopped ? "warning" : undefined}>{files.last_scan_at ? `Last scan ${timeAgo(files.last_scan_at)}` : "Never scanned"}</span>
            </li>
            <li>
                <Link to="/files?show=blocked">{count(files.blocked, "file")} blocked by the scan</Link>
                {files.public_blocked > 0 && <span className={styles.value} data-tone="danger">{formatNumber(files.public_blocked)} still public</span>}
            </li>
            {files.failed_previews > 0 && <li><span>{count(files.failed_previews, "file")} without a preview</span><span className={styles.value}>Download to review</span></li>}
            {schedules.map(schedule => <li key={schedule.term}><span>{schedule.term} schedule</span><span className={styles.value}>Updated {timeAgo(schedule.synced_at)}</span></li>)}
        </ul>
    );
}
