import {ActivityList} from "@/components/activity/activity_list";
import {Empty, ErrorNotice, FilterTabs, ListState, LoadMore, Page} from "@/components/ui/page";
import {type AdminActivityEntry, type AdminActivityType, listAdminActivity} from "@/lib/admin_api";
import {useChanges} from "@/lib/changes";
import {formatDay} from "@/lib/format";
import {useList} from "@/lib/use_list";
import {useUrlParam} from "@/lib/url_state";
import styles from "./activity.module.scss";

const tabs: { value: AdminActivityType; label: string }[] = [
    {value: "all", label: "All"},
    {value: "reviews", label: "Reviews"},
    {value: "replies", label: "Replies"},
    {value: "photos", label: "Photos"},
    {value: "ratings", label: "Votes"},
    {value: "files", label: "Files"},
    {value: "requests", label: "Requests"},
    {value: "catalog", label: "Professors and courses"},
];

export function ActivityPage() {
    const [param, setParam] = useUrlParam("type");
    const type = tabs.find(tab => tab.value === param)?.value ?? "all";
    const list = useList<AdminActivityEntry>(type, async (offset, signal) => {
        const page = await listAdminActivity({type, limit: 50, offset}, signal);
        return {items: page.entries, hasMore: page.has_more};
    }, entry => entry.id);
    useChanges(list.reload);

    const days = new Map<string, AdminActivityEntry[]>();
    for (const entry of list.items) {
        const day = formatDay(entry.created_at);
        days.set(day, [...days.get(day) ?? [], entry]);
    }

    return (
        <Page narrow description="Every decision admins have made." title="Activity log">
            <FilterTabs label="Show" tabs={tabs} value={type} onValue={value => setParam(value === "all" ? "" : value)}/>
            <ListState empty={<Empty title="Nothing here yet"/>} list={list} shape="activity"/>
            {[...days].map(([day, entries]) => (
                <section className={styles.day} key={day}>
                    <h2>{day}</h2>
                    <ActivityList entries={entries}/>
                </section>
            ))}
            {list.items.length > 0 && list.error && <ErrorNotice>{list.error}</ErrorNotice>}
            {list.hasMore && <LoadMore loading={list.loadingMore} onClick={list.loadMore}/>}
        </Page>
    );
}
