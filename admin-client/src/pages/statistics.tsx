import {type ReactNode, useEffect, useMemo, useState} from "react";
import {LineChart, type LineSeries} from "@/components/admin/line_chart";
import {DetailsLink} from "@/components/details/details_context";
import {Button} from "@/components/ui/button";
import {listStyles} from "@/components/ui/list";
import {Blank, Empty, FilterTabs, Loading, Page} from "@/components/ui/page";
import {Select} from "@/components/ui/select";
import {type AdminStatsBucket, type AdminStatsCounts, type AdminStatsPoint, type AdminStatsRangeKey, type AdminStatsResponse, getAdminStats} from "@/lib/admin_api";
import {errorMessage, formatNumber} from "@/lib/format";
import {useUrlFilters} from "@/lib/url_state";
import {cn} from "@/lib/utils";
import styles from "./statistics.module.scss";

const ranges: { value: AdminStatsRangeKey; label: string; before: string }[] = [
    {value: "7d", label: "7 days", before: "in the 7 days before"},
    {value: "30d", label: "30 days", before: "in the 30 days before"},
    {value: "90d", label: "90 days", before: "in the 90 days before"},
    {value: "12m", label: "12 months", before: "in the year before"},
    {value: "all", label: "All time", before: ""},
];
const buckets = [{value: "day", label: "By day"}, {value: "week", label: "By week"}, {value: "month", label: "By month"}] as const;
const defaults = {range: "30d", bucket: ""};

const [first, second, third, fourth] = ["var(--series-1)", "var(--series-2)", "var(--series-3)", "var(--series-4)"];
const formatPercent = (value: number) => `${value.toFixed(value >= 10 || value === 0 ? 0 : 1)}%`;

export function StatisticsPage() {
    const [view, setView] = useUrlFilters(defaults);
    const range = view.range as AdminStatsRangeKey;
    const bucket = (view.bucket || undefined) as AdminStatsBucket | undefined;
    const [data, setData] = useState<AdminStatsResponse | null>(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");
    const [version, setVersion] = useState(0);

    useEffect(() => {
        const controller = new AbortController();
        setLoading(true);
        setError("");
        getAdminStats(controller.signal, {range, bucket})
            .then(setData)
            .catch((err: unknown) => {
                if (!controller.signal.aborted) setError(errorMessage(err, "Check your connection and try again."));
            })
            .finally(() => {
                if (!controller.signal.aborted) setLoading(false);
            });
        return () => controller.abort();
    }, [bucket, range, version]);

    return (
        <Page
            actions={<Select aria-label="Group by" options={buckets} value={data?.range.bucket ?? bucket ?? "day"} onValue={value => setView({...view, bucket: value})}/>}
            description="Days start at midnight in the UAE. Today is still being counted."
            title="Statistics"
        >
            <FilterTabs label="Period" tabs={ranges} value={range} onValue={value => setView({range: value, bucket: ""})}/>
            {error && <Empty alert actions={<Button type="button" variant="outline" onClick={() => setVersion(current => current + 1)}>Try again</Button>} title="The statistics could not be loaded">{error}</Empty>}
            {!data && loading && (
                <div className={styles.content}>
                    <Section title="What students sent">
                        <div className={styles.figures}>
                            {["Reviews", "Replies", "Votes on reviews", "Files", "Professor requests", "People who took part"].map(label => <Figure before={<Blank width="120px"/>} key={label} label={label} value={<Blank width="70px"/>}/>)}
                        </div>
                        <Loading shape="charts"/>
                    </Section>
                </div>
            )}
            {data && !error && (
                <div className={cn(styles.content, loading && styles.updating)}>
                    <Statistics before={ranges.find(option => option.value === data.range.key)?.before ?? ""} data={data}/>
                </div>
            )}
        </Page>
    );
}

function Statistics({data, before}: { data: AdminStatsResponse; before: string }) {
    const {current, previous, totals, turnaround, range: {bucket}} = data;
    const axis = useMemo(() => ({
        labels: data.series.map(point => axisLabel(point.start, bucket)),
        tooltipLabels: data.series.map(point => periodLabel(point.start, bucket)),
    }), [bucket, data.series]);

    const line = (label: string, color: string, value: (point: AdminStatsPoint) => number | null): LineSeries => ({key: label, label, color, values: data.series.map(value)});
    const share = (part: keyof AdminStatsCounts) => (point: AdminStatsPoint) => point.reviews > 0 ? (point[part] / point.reviews) * 100 : null;
    const shareOf = (part: number) => current.reviews ? formatPercent((part / current.reviews) * 100) : "–";
    const total = (label: string, key: keyof AdminStatsCounts) => <Figure before={previous && before ? `${formatNumber(previous[key])} ${before}` : undefined} label={label} value={formatNumber(current[key])}/>;

    return (
        <>
            <Section title="What students sent">
                <div className={styles.figures}>
                    {total("Reviews", "reviews")}
                    {total("Replies", "replies")}
                    {total("Votes on reviews", "ratings")}
                    {total("Files", "course_files")}
                    {total("Professor requests", "professor_requests")}
                    {total("People who took part", "active_contributors")}
                </div>
                <LineChart
                    {...axis}
                    series={[
                        line("Reviews", first, point => point.reviews),
                        line("Replies", second, point => point.replies),
                        line("Files", third, point => point.course_files),
                        line("Professor requests", fourth, point => point.professor_requests),
                    ]}
                    title="Sent by students"
                />
                <div className={styles.pair}>
                    <LineChart {...axis} description="Anyone who sent a review, reply, vote, file or request." series={[line("People", first, point => point.active_contributors)]} title="People who took part"/>
                    <LineChart {...axis} series={[line("Likes", first, point => point.helpful_ratings), line("Dislikes", second, point => point.ratings - point.helpful_ratings)]} title="Votes on reviews"/>
                </div>
            </Section>

            <Section title="Reviews">
                <div className={styles.figures}>
                    <Figure label="Average rating" value={current.reviews ? (current.review_score_sum / current.reviews).toFixed(1) : "–"}/>
                    <Figure label="Recommend the professor" value={shareOf(current.positive_reviews)}/>
                    <Figure label="From verified students" value={shareOf(current.verified_reviews)}/>
                    <Figure label="Hidden now" value={shareOf(current.hidden_reviews)}/>
                    <Figure label="Deleted by the student" value={formatNumber(current.deleted_reviews)}/>
                </div>
                <LineChart
                    {...axis}
                    formatAxis={value => `${value}%`}
                    formatValue={formatPercent}
                    maxValue={100}
                    series={[line("Recommend", first, share("positive_reviews")), line("Verified student", second, share("verified_reviews")), line("Hidden now", third, share("hidden_reviews"))]}
                    title="Share of reviews"
                />
                <div className={styles.pair}>
                    <Panel title="Most reviewed professors">
                        {data.top_professors.length === 0 ? <p className={styles.none}>No reviews in this period.</p> : (
                            <table className={listStyles.table}>
                                <tbody>
                                    {data.top_professors.map(professor => (
                                        <tr key={professor.email}>
                                            <td><DetailsLink dir="auto" id={professor.email} type="professor">{professor.name}</DetailsLink><small>{professor.university}</small></td>
                                            <td className={listStyles.number}>{formatNumber(professor.reviews)}</td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        )}
                    </Panel>
                    <Panel title="Universities with the most reviews">
                        <Bars items={data.reviews_by_university.map(item => ({label: item.key, value: item.count}))}/>
                    </Panel>
                </div>
            </Section>

            <Section title="Decisions">
                <div className={styles.figures}>
                    <Figure label="Usual wait, reports" value={formatHours(turnaround.reports_hours)}/>
                    <Figure label="Usual wait, files" value={formatHours(turnaround.course_files_hours)}/>
                    <Figure label="Usual wait, professor requests" value={formatHours(turnaround.professor_requests_hours)}/>
                </div>
                <LineChart
                    {...axis}
                    series={[line("Reports received", first, point => point.reports), line("Reports closed", second, point => point.reports_resolved), line("Decisions made", third, point => point.moderation_actions)]}
                    title="Reports and decisions"
                />
            </Section>

            <Section title="Visitors">
                <div className={styles.figures}>
                    {total("New visitors", "sessions")}
                    {total("New accounts", "signups")}
                    {total("Professor page views", "professor_views")}
                    {total("Course page views", "course_views")}
                    {total("File downloads", "file_downloads")}
                </div>
                <div className={styles.pair}>
                    <LineChart
                        {...axis}
                        description="Counted by day since November 2026."
                        series={[line("Professor pages", first, point => point.professor_views), line("Course pages", second, point => point.course_views), line("File downloads", third, point => point.file_downloads)]}
                        title="Views and downloads"
                    />
                    <LineChart {...axis} description="Not recorded between August 2025 and November 2026." series={[line("New visitors", first, point => point.sessions)]} title="New visitors"/>
                </div>
            </Section>

            <Section title="SpaceRead in total">
                <div className={styles.figures}>
                    <Figure label="Public reviews" value={formatNumber(totals.reviews)}/>
                    <Figure label="Professors" value={formatNumber(totals.professors)}/>
                    <Figure label="Courses" value={formatNumber(totals.courses)}/>
                    <Figure label="Files" value={formatNumber(totals.course_files)}/>
                    <Figure label="Votes" value={formatNumber(totals.ratings)}/>
                    <Figure label="Accounts" value={formatNumber(totals.users)}/>
                    <Figure label="Page views" value={formatNumber(totals.professor_views + totals.course_views)}/>
                    <Figure label="File downloads" value={formatNumber(totals.file_downloads)}/>
                </div>
            </Section>
        </>
    );
}

function Section({title, children}: { title: string; children: ReactNode }) {
    return <section className={styles.section}><h2>{title}</h2>{children}</section>;
}

function Panel({title, children}: { title: string; children: ReactNode }) {
    return <section className={styles.panel}><h3>{title}</h3>{children}</section>;
}

function Figure({label, value, before}: { label: string; value: ReactNode; before?: ReactNode }) {
    return <div className={styles.figure}><span>{label}</span><strong>{value}</strong>{before && <small>{before}</small>}</div>;
}

function Bars({items}: { items: { label: string; value: number }[] }) {
    if (items.length === 0) return <p className={styles.none}>No reviews in this period.</p>;
    const max = Math.max(...items.map(item => item.value));
    return (
        <ul className={styles.bars}>
            {items.map(item => (
                <li key={item.label}>
                    <div><span>{item.label}</span><strong>{formatNumber(item.value)}</strong></div>
                    <div style={{width: `${Math.max(1, (item.value / max) * 100)}%`}}/>
                </li>
            ))}
        </ul>
    );
}

function formatHours(hours: number | null) {
    if (hours === null) return "–";
    if (hours < 1) return `${Math.max(1, Math.round(hours * 60))} min`;
    return hours < 48 ? `${Math.round(hours)} hours` : `${Math.round(hours / 24)} days`;
}

const day = new Intl.DateTimeFormat("en-GB", {day: "numeric", month: "short"});
const longDay = new Intl.DateTimeFormat("en-GB", {weekday: "short", day: "numeric", month: "short", year: "numeric"});
const month = new Intl.DateTimeFormat("en-GB", {month: "short", year: "numeric"});

function parseDay(value: string) {
    const [year, monthNumber, date] = value.split("-").map(Number);
    return new Date(year, monthNumber - 1, date);
}

function axisLabel(start: string, bucket: AdminStatsBucket) {
    return (bucket === "month" ? month : day).format(parseDay(start));
}

function periodLabel(start: string, bucket: AdminStatsBucket) {
    const date = parseDay(start);
    if (bucket === "month") return month.format(date);
    if (bucket === "day") return longDay.format(date);
    const end = new Date(date);
    end.setDate(end.getDate() + 6);
    return `${day.format(date)} – ${day.format(end)} ${end.getFullYear()}`;
}
