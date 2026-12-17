import SearchBox from "../components/searchbox.tsx";
import lookupStyles from "../styles/pages/lookup.module.scss";
import PageMetadata from "../components/page_metadata.tsx";
import PageTitle from "../components/page_title.tsx";

export default function CourseLookup() {
    return (
        <>
            <PageMetadata
                title="UAEU Course Materials · SpaceRead"
                description="Share and find notes, slides, videos, and files for courses at United Arab Emirates University (UAEU)."
                canonicalPath="/course"
            />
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
            </div>
        </>
    )
}
