import {useState} from "react";
import {useDetails} from "@/components/details/details_context";
import {Badge} from "@/components/ui/badge";
import {listStyles as styles, openRow} from "@/components/ui/list";
import {Empty, ErrorNotice, Filters, ListState, LoadMore, Page, SearchBox} from "@/components/ui/page";
import {Select} from "@/components/ui/select";
import {type AdminCatalogProfessor, type AdminCatalogProfessorQuery, listAdminCatalogProfessors} from "@/lib/admin_api";
import {useChanges} from "@/lib/changes";
import {count, formatNumber} from "@/lib/format";
import {useList} from "@/lib/use_list";
import {useUrlFilters} from "@/lib/url_state";

const defaults = {search: "", university: "", visible: "any", sort: "reviews"};
const statuses = [{value: "any", label: "Public and hidden"}, {value: "visible", label: "Public"}, {value: "hidden", label: "Hidden"}] as const;
const sorts = [{value: "reviews", label: "Most reviews"}, {value: "fewest_reviews", label: "Fewest reviews"}, {value: "views", label: "Most views"}, {value: "name", label: "Name"}] as const;

export function ProfessorsPage() {
    const {open} = useDetails();
    const [filters, setFilters] = useUrlFilters(defaults);
    const [universities, setUniversities] = useState<string[]>([]);
    const list = useList<AdminCatalogProfessor>(JSON.stringify(filters), async (offset, signal) => {
        const page = await listAdminCatalogProfessors(signal, {...filters as AdminCatalogProfessorQuery, offset});
        setUniversities(page.universities);
        return {items: page.professors, hasMore: offset + page.professors.length < page.total && page.professors.length > 0, total: page.total};
    }, professor => professor.email);

    useChanges(change => {
        if (change.kind !== "professor") return;
        list.setItems(current => current.flatMap(item => item.email !== change.email ? [item] : change.professor ? [{...item, ...change.professor}] : []));
    });

    return (
        <Page title="Professors">
            <Filters>
                <SearchBox placeholder="Search name or email" value={filters.search} onSearch={search => setFilters({...filters, search})}/>
                <Select aria-label="University" options={[{value: "", label: "Every university"}, ...universities.map(value => ({value, label: value}))]} value={filters.university} onValue={university => setFilters({...filters, university})}/>
                <Select aria-label="Status" options={statuses} value={filters.visible as typeof statuses[number]["value"]} onValue={visible => setFilters({...filters, visible})}/>
                <Select aria-label="Order" options={sorts} value={filters.sort as typeof sorts[number]["value"]} onValue={sort => setFilters({...filters, sort})}/>
            </Filters>
            <ListState empty={<Empty title="No professors found"/>} list={list} shape="table"/>
            {list.items.length > 0 && (
                <>
                    <p className={styles.total}>{count(list.total ?? list.items.length, "professor")}</p>
                    <table className={styles.table}>
                        <thead><tr><th>Professor</th><th className={styles.optional}>University</th><th className={styles.number}>Reviews</th><th className={`${styles.number} ${styles.optional}`}>Views</th></tr></thead>
                        <tbody>
                            {list.items.map(professor => (
                                <tr key={professor.email} onClick={event => openRow(event, () => open("professor", professor.email))}>
                                    <td>
                                        <button className={styles.title} dir="auto" type="button">{professor.name}</button> {!professor.visible && <Badge variant="danger">Hidden</Badge>}
                                        <small>{professor.email}</small>
                                    </td>
                                    <td className={styles.optional}>{professor.university}<small>{professor.college}</small></td>
                                    <td className={styles.number}>{formatNumber(professor.review_count)}</td>
                                    <td className={`${styles.number} ${styles.optional}`}>{formatNumber(professor.views)}</td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </>
            )}
            {list.items.length > 0 && list.error && <ErrorNotice>{list.error}</ErrorNotice>}
            {list.hasMore && <LoadMore loading={list.loadingMore} onClick={list.loadMore}/>}
        </Page>
    );
}
