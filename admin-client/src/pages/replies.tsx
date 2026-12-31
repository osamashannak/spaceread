import {useDetails} from "@/components/details/details_context";
import {ReviewMedia, StatusBadge, WrittenText} from "@/components/review/review_parts";
import {Badge} from "@/components/ui/badge";
import {ListItem, listStyles} from "@/components/ui/list";
import {Empty, ErrorNotice, FilterTabs, Filters, ListState, LoadMore, Page, SearchBox} from "@/components/ui/page";
import {type AdminReviewReplySummary, listAdminReviewReplies} from "@/lib/admin_api";
import {useAdminData} from "@/layouts/admin_data";
import {useChanges} from "@/lib/changes";
import {count} from "@/lib/format";
import {useList} from "@/lib/use_list";
import {useUrlFilters} from "@/lib/url_state";

const defaults = {show: "any", search: ""};
type Show = "any" | "reported" | "visible" | "hidden";

export function RepliesPage() {
    const {open} = useDetails();
    const [filters, setFilters] = useUrlFilters(defaults);
    const show = filters.show as Show;
    const {counts} = useAdminData();
    const tabs: { value: Show; label: string; count?: number }[] = [
        {value: "any", label: "All"},
        {value: "reported", label: "Reported", count: counts?.reported_replies || undefined},
        {value: "visible", label: "Public"},
        {value: "hidden", label: "Hidden"},
    ];
    const list = useList<AdminReviewReplySummary>(JSON.stringify(filters), async (offset, signal) => {
        const page = await listAdminReviewReplies({
            ...(show === "reported" ? {open_reports: "has"} : {visible: show}), search: filters.search, limit: 50, offset,
        }, signal);
        return {items: page.replies, hasMore: page.has_more};
    }, reply => reply.id);

    useChanges(change => {
        if (change.kind !== "reply") return;
        const {id, visible, reviewed, deleted_at, open_report_count} = change.reply;
        list.setItems(current => current.map(item => item.id === id ? {...item, visible, reviewed, deleted_at, open_report_count} : item));
    });

    return (
        <Page title="Replies">
            <FilterTabs label="Show" tabs={tabs} value={show} onValue={value => setFilters({...filters, show: value})}/>
            <Filters><SearchBox placeholder="Search replies" value={filters.search} onSearch={search => setFilters({...filters, search})}/></Filters>
            <ListState empty={show === "reported" && !filters.search ? <Empty title="No reports to check">Replies appear here when a student reports them.</Empty> : <Empty title="No replies found"/>} list={list}/>
            {list.items.length > 0 && (
                <ul className={listStyles.list}>
                    {list.items.map(reply => (
                        <ListItem
                            badges={(
                                <>
                                    {reply.op && <Badge variant="info">Wrote the review</Badge>}
                                    {Boolean(reply.open_report_count) && <Badge variant="warning">{count(reply.open_report_count!, "report")}</Badge>}
                                    {reply.deleted_at ? <Badge>Deleted</Badge> : !reply.visible && <StatusBadge status={{label: "Hidden", tone: "danger"}}/>}
                                </>
                            )}
                            key={reply.id}
                            time={reply.created_at}
                            title={reply.author ?? "Student"}
                            onOpen={() => open("reply", reply.id)}
                        >
                            {(reply.text || !reply.gif) && <WrittenText clamp text={reply.text}/>}
                            <ReviewMedia review={reply} small/>
                            <div className={listStyles.quote}><bdi>{reply.professor_name}</bdi><WrittenText clamp text={reply.review_text}/></div>
                        </ListItem>
                    ))}
                </ul>
            )}
            {list.items.length > 0 && list.error && <ErrorNotice>{list.error}</ErrorNotice>}
            {list.hasMore && <LoadMore loading={list.loadingMore} onClick={list.loadMore}/>}
        </Page>
    );
}
