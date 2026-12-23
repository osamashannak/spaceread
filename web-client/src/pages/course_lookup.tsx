import SearchBox from "../components/searchbox.tsx";
import PageMetadata from "../components/page_metadata.tsx";
import {COURSE_LOOKUP_TEXT} from "../lib/page_metadata_text.ts";
import PlannerLink from "../components/planner_link.tsx";
import SearchPage from "../components/search_page.tsx";

export default function CourseLookup() {
    return (
        <>
            <PageMetadata {...COURSE_LOOKUP_TEXT}/>
            <SearchPage
                type="course"
                title="Courses"
                intro="Notes, slides and files from UAEU students"
                search={<SearchBox type={"course"} placeholder={"Search by course code or name"}/>}
            >
                <PlannerLink/>
            </SearchPage>
        </>
    )
}
