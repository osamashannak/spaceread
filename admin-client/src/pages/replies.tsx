import {useDetails} from "@/components/details/details_context";
import {ReviewMedia, StatusBadge, WrittenText} from "@/components/review/review_parts";
import {Badge} from "@/components/ui/badge";
import {ListItem, listStyles} from "@/components/ui/list";
import {Empty, ErrorNotice, FilterTabs, Filters, ListState, LoadMore, Page, SearchBox} from "@/components/ui/page";
import {type AdminReviewReplySummary, listAdminReviewReplies} from "@/lib/admin_api";
import {useChanges} from "@/lib/changes";
import {useList} from "@/lib/use_list";
import {useUrlFilters} from "@/lib/url_state";

const defaults = {visible: "any", search: ""};
type Visible = "any" | "visible" | "hidden";
const tabs = [{value: "any", label: "All"}, {value: "visible", label: "Public"}, {value: "hidden", label: "Hidden"}] as const;

export function RepliesPage() {
    const {open} = useDetails();
    const [filters, setFilters] = useUrlFilters(defaults);
    const visible = filters.visible as Visible;
    const list = useList<AdminReviewReplySummary>(JSON.stringify(filters), async (offset, signal) => {
        const page = await listAdminReviewReplies({visible, search: filters.search, limit: 50, offset}, signal);
        return {items: page.replies, hasMore: page.has_more};
    }, reply => reply.id);

    useChanges(change => {
        if (change.kind !== "reply") return;
        const {id, visible: shown, reviewed, deleted_at} = change.reply;
        list.setItems(current => current.map(item => item.id === id ? {...item, visible: shown, reviewed, deleted_at} : item));
    });

    return (
        <Page title="Replies">
            <FilterTabs label="Show" tabs={tabs} value={visible} onValue={value => setFilters({...filters, visible: value})}/>
            <Filters><SearchBox placeholder="Search replies" value={filters.search} onSearch={search => setFilters({...filters, search})}/></Filters>
            <ListState empty={<Empty title="No replies found"/>} list={list}/>
            {list.items.length > 0 && (
                <ul className={listStyles.list}>
                    {list.items.map(reply => (
                        <ListItem
                            badges={(
                                <>
                                    {reply.op && <Badge variant="info">Wrote the review</Badge>}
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
