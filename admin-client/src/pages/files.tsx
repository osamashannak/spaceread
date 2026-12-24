import {Link} from "react-router-dom";
import {useDetails} from "@/components/details/details_context";
import {StatusBadge} from "@/components/review/review_parts";
import {Badge} from "@/components/ui/badge";
import {Button} from "@/components/ui/button";
import {ListItem, listStyles} from "@/components/ui/list";
import {Empty, ErrorNotice, FilterTabs, Filters, ListState, LoadMore, Page, SearchBox} from "@/components/ui/page";
import {Select} from "@/components/ui/select";
import {type AdminCourseFileFilters, type AdminCourseFileSummary, listAdminCourseFiles} from "@/lib/admin_api";
import {useChanges} from "@/lib/changes";
import {count, formatBytes} from "@/lib/format";
import {fileStatus, scanLabels} from "@/lib/labels";
import {useList} from "@/lib/use_list";
import {useUrlFilters} from "@/lib/url_state";

const defaults = {show: "all", search: "", sort: "newest"};
const pageSize = 50;

const tabs = [
    {value: "all", label: "All"},
    {value: "blocked", label: "Blocked by the scan"},
    {value: "waiting", label: "Waiting for the scan"},
    {value: "public", label: "Public"},
    {value: "rejected", label: "Rejected"},
] as const;
type Show = typeof tabs[number]["value"];

const sorts = [{value: "newest", label: "Newest first"}, {value: "oldest", label: "Oldest first"}, {value: "largest", label: "Largest first"}, {value: "most_downloads", label: "Most downloaded"}] as const;

const filtersFor: Record<Show, Partial<AdminCourseFileFilters>> = {
    all: {},
    blocked: {scan_status: "blocked"},
    waiting: {scan_status: "pending"},
    public: {visible: "visible"},
    rejected: {visible: "hidden", reviewed: "reviewed"},
};

const emptyText: Record<Show, string> = {
    all: "No files found",
    blocked: "Nothing is blocked",
    waiting: "Every file has been scanned",
    public: "No public files found",
    rejected: "No rejected files found",
};

export function FilesPage() {
    const {open} = useDetails();
    const [filters, setFilters] = useUrlFilters(defaults);
    const show = filters.show as Show;
    const list = useList<AdminCourseFileSummary>(JSON.stringify(filters), async (offset, signal) => {
        const {files} = await listAdminCourseFiles(
            {needs_attention: false, search: filters.search, sort: filters.sort as AdminCourseFileFilters["sort"], ...filtersFor[show]},
            {limit: pageSize, offset},
            signal,
        );
        return {items: files, hasMore: files.length === pageSize};
    }, file => file.id);

    useChanges(change => {
        if (change.kind === "file") list.setItems(current => current.map(item => item.id === change.file.id ? change.file : item));
    });

    return (
        <Page actions={<Button asChild><Link to="/files/review">Review files</Link></Button>} title="All files">
            <FilterTabs label="Show" tabs={tabs} value={show} onValue={value => setFilters({...filters, show: value})}/>
            <Filters>
                <SearchBox placeholder="Search name, course or ID" value={filters.search} onSearch={search => setFilters({...filters, search})}/>
                <Select aria-label="Order" options={sorts} value={filters.sort as typeof sorts[number]["value"]} onValue={sort => setFilters({...filters, sort})}/>
            </Filters>
            <ListState empty={<Empty title={emptyText[show]}/>} list={list}/>
            {list.items.length > 0 && (
                <ul className={listStyles.list}>
                    {list.items.map(file => (
                        <ListItem
                            badges={(
                                <>
                                    <StatusBadge status={fileStatus(file)}/>
                                    {file.scan.status !== "clean" && <StatusBadge status={scanLabels[file.scan.status]}/>}
                                    {Boolean(file.open_reports?.length) && <Badge variant="warning">{count(file.open_reports!.length, "report")}</Badge>}
                                </>
                            )}
                            key={file.id}
                            time={file.created_at}
                            title={file.name}
                            onOpen={() => open("file", file.id)}
                        >
                            <div className={listStyles.meta}>
                                <span>{file.course_tag}{file.course_name !== file.course_tag && ` · ${file.course_name}`}</span>
                                <span>{formatBytes(file.size)}</span>
                                {file.download_count > 0 && <span>{count(file.download_count, "download")}</span>}
                            </div>
                        </ListItem>
                    ))}
                </ul>
            )}
            {list.items.length > 0 && list.error && <ErrorNotice>{list.error}</ErrorNotice>}
            {list.hasMore && <LoadMore loading={list.loadingMore} onClick={list.loadMore}/>}
        </Page>
    );
}
