import {type FormEvent, useState} from "react";
import {ExternalLink} from "lucide-react";
import {Button} from "@/components/ui/button";
import {Dialog} from "@/components/ui/dialog";
import {Input} from "@/components/ui/input";
import {listStyles as styles, openRow} from "@/components/ui/list";
import {Empty, ErrorNotice, Filters, ListState, LoadMore, Page, SearchBox, Spinner} from "@/components/ui/page";
import {Select} from "@/components/ui/select";
import {useToast} from "@/components/ui/toast";
import {type AdminCatalogCourse, listAdminCatalogCourses, updateAdminCatalogCourse} from "@/lib/admin_api";
import {count, errorMessage, formatNumber} from "@/lib/format";
import {publicSiteUrl} from "@/lib/public_site";
import {useList} from "@/lib/use_list";
import {useUrlFilters} from "@/lib/url_state";

const defaults = {search: "", sort: "views"};
const sorts = [{value: "views", label: "Most views"}, {value: "files", label: "Most files"}, {value: "tag", label: "Course code"}] as const;
type Sort = typeof sorts[number]["value"];

export function CoursesPage() {
    const [filters, setFilters] = useUrlFilters(defaults);
    const [editing, setEditing] = useState<AdminCatalogCourse | null>(null);
    const list = useList<AdminCatalogCourse>(JSON.stringify(filters), async (offset, signal) => {
        const page = await listAdminCatalogCourses(signal, {search: filters.search, sort: filters.sort as Sort, offset});
        return {items: page.courses, hasMore: offset + page.courses.length < page.total && page.courses.length > 0, total: page.total};
    }, course => course.tag);

    return (
        <Page title="Courses">
            <Filters>
                <SearchBox placeholder="Search code or name" value={filters.search} onSearch={search => setFilters({...filters, search})}/>
                <Select aria-label="Order" options={sorts} value={filters.sort as Sort} onValue={sort => setFilters({...filters, sort})}/>
            </Filters>
            <ListState empty={<Empty title="No courses found"/>} list={list} shape="table"/>
            {list.items.length > 0 && (
                <>
                    <p className={styles.total}>{count(list.total ?? list.items.length, "course")}</p>
                    <table className={styles.table}>
                        <thead><tr><th>Course</th><th className={styles.number}>Public files</th><th className={`${styles.number} ${styles.optional}`}>Professors</th><th className={`${styles.number} ${styles.optional}`}>Views</th></tr></thead>
                        <tbody>
                            {list.items.map(course => (
                                <tr key={course.tag} onClick={event => openRow(event, () => setEditing(course))}>
                                    <td><button className={styles.title} type="button">{course.tag}</button><small>{course.name}</small></td>
                                    <td className={styles.number}>{formatNumber(course.visible_file_count)}{course.file_count > course.visible_file_count && <small>of {formatNumber(course.file_count)}</small>}</td>
                                    <td className={`${styles.number} ${styles.optional}`}>{formatNumber(course.professor_count)}</td>
                                    <td className={`${styles.number} ${styles.optional}`}>{formatNumber(course.views)}</td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </>
            )}
            {list.items.length > 0 && list.error && <ErrorNotice>{list.error}</ErrorNotice>}
            {list.hasMore && <LoadMore loading={list.loadingMore} onClick={list.loadMore}/>}
            {editing && (
                <CourseDialog course={editing} onClose={() => setEditing(null)} onSaved={course => {
                    list.setItems(current => current.map(item => item.tag === course.tag ? course : item));
                    setEditing(null);
                }}/>
            )}
        </Page>
    );
}

function CourseDialog({course, onClose, onSaved}: { course: AdminCatalogCourse; onClose: () => void; onSaved: (course: AdminCatalogCourse) => void }) {
    const toast = useToast();
    const [name, setName] = useState(course.name);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");

    async function save(event: FormEvent) {
        event.preventDefault();
        setBusy(true);
        setError("");
        try {
            const response = await updateAdminCatalogCourse(course.tag, {name: name.trim()});
            toast("Course saved");
            onSaved(response.course);
        } catch (err) {
            setError(errorMessage(err));
            setBusy(false);
        }
    }

    return (
        <Dialog
            actions={(
                <>
                    <Button asChild variant="ghost"><a href={publicSiteUrl(`/course/${encodeURIComponent(course.tag)}`)} rel="noreferrer" target="_blank"><ExternalLink size={16}/> Open its page</a></Button>
                    <Button disabled={busy || !name.trim() || name.trim() === course.name} form="course" type="submit">{busy && <Spinner/>} Save</Button>
                </>
            )}
            title={course.tag}
            onClose={() => !busy && onClose()}
        >
            <form id="course" onSubmit={event => void save(event)}>
                <label>Name<Input autoFocus dir="auto" maxLength={200} required value={name} onChange={event => setName(event.target.value)}/></label>
            </form>
            {error && <ErrorNotice>{error}</ErrorNotice>}
        </Dialog>
    );
}
