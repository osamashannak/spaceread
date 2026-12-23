import SearchBox from "../components/searchbox.tsx";
import lookupStyles from "../styles/pages/lookup.module.scss";
import PageMetadata from "../components/page_metadata.tsx";
import {COURSE_LOOKUP_TEXT} from "../lib/page_metadata_text.ts";
import PageTitle from "../components/page_title.tsx";
import PlannerLink from "../components/planner_link.tsx";

export default function CourseLookup() {
    return (
        <>
            <PageMetadata {...COURSE_LOOKUP_TEXT}/>
            <div className={lookupStyles.lookupPage}>
                <PageTitle text="Courses"/>
                <p className={lookupStyles.lookupIntro}>
                    Share and find notes, slides, videos, and files for UAEU courses.
                </p>
                <section className={lookupStyles.lookupPanel}>
                    <p className={lookupStyles.panelLabel}>Search UAEU courses</p>
                    <SearchBox
                        type={"course"}
                        placeholder={"Search by course code or name"}
                    />
                </section>
                <PlannerLink/>
            </div>
        </>
    )
}
