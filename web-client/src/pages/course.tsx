import {CourseAPI} from "../typed/course.ts";
import {useEffect, useState} from "react";
import {useLocation, useNavigate, useParams} from "react-router-dom";
import type {CourseItem} from "../typed/searchbox.ts";
import {getCourse, getCoursesList} from "../api/course.ts";
import Skeleton from "react-loading-skeleton";
import styles from "../styles/pages/course.module.scss";
import fileStyles from "../styles/components/course/file.module.scss";
import BackArrow from "../components/backarrow.tsx";
import PageMetadata from "../components/page_metadata.tsx";
import {headingFromState} from "../lib/view_transition.ts";
import {coursePageText} from "../lib/page_metadata_text.ts";
import {useRowsToKeepPlace} from "../lib/scroll_memory.ts";
import {savedPart, savePart} from "../lib/saved_page.ts";
import {courseWithSameCode} from "../lib/similar_courses.ts";
import FileSkeleton from "../components/skeletons/file.tsx";
import TextSkeleton from "../components/skeletons/text.tsx";
import FileUpload from "../components/course/file_upload.tsx";
import File from "../components/course/file.tsx";
import CourseNotFound from "../components/course/course_not_found.tsx";
import LoadError from "../components/load_error.tsx";


// The least height a row of files takes up.
const FILE_HEIGHT = 75;

// The course as it was before a refresh.
function savedCourse(tag: string) {
    const course = savedPart<CourseAPI>("course");
    return course?.tag.toLowerCase() === tag.toLowerCase() ? course : undefined;
}

export default function Course() {
    const [result, setResult] = useState<{
        tag: string | undefined;
        course: CourseAPI | undefined | null;
        failed?: boolean;
        // Every course, to find the ones like a course that doesn't exist.
        others?: CourseItem[];
    }>();
    const [requestVersion, setRequestVersion] = useState(0);
    const {tag} = useParams();
    const navigate = useNavigate();
    const heading = headingFromState(useLocation().state);
    const rowsToKeepPlace = useRowsToKeepPlace(FILE_HEIGHT);
    const course = result && result.tag === tag ? result.course : undefined;
    const failed = result?.tag === tag && result?.failed;

    useEffect(() => savePart("course", () => course === undefined ? savedPart("course") : course), [course]);

    useEffect(() => {
        let active = true;
        setResult({tag, course: undefined});

        if (!tag) {
            setResult({tag, course: null});
            return;
        }

        (async () => {
            const course = await getCourse(tag.toLowerCase());
            const others = course === null ? await getCoursesList() ?? [] : [];
            if (!active) return;

            const meant = courseWithSameCode(others, tag);
            if (meant) {
                navigate(`/course/${encodeURIComponent(meant.tag)}`, {replace: true, state: {heading: meant.name}});
                return;
            }

            // Without a connection, a refresh shows the files that were already here.
            const shown = course === undefined ? savedCourse(tag) : course;
            setResult({tag, course: shown, failed: shown === undefined, others});
        })();

        return () => {
            active = false;
        };
    }, [tag, requestVersion, navigate]);

    if (failed) {
        return (
            <div className={styles.coursePage}>
                <PageMetadata
                    title="UAEU Course Materials · SpaceRead"
                    description="Find notes, slides, videos, and files for courses at United Arab Emirates University (UAEU)."
                />
                <BackArrow text={"Course"}/>
                <div className={styles.loadError}>
                    <LoadError title="We couldn't load this course" onRetry={() => setRequestVersion(version => version + 1)}/>
                </div>
            </div>
        )
    }

    if (course === undefined) {
        const name = heading ?? (tag ? savedCourse(tag)?.name : undefined);

        return (
            // Same key and same first elements as the loaded page below, so the heading stays put when the data arrives.
            <div key={tag} className={styles.coursePage} data-loading>
                <PageMetadata
                    title="UAEU Course Materials · SpaceRead"
                    description="Find notes, slides, videos, and files for courses at United Arab Emirates University (UAEU)."
                />
                <BackArrow text={"Course"}/>
                <section className={styles.courseInfoHead}>
                    <h2 style={{width: "100px"}}><Skeleton/></h2>
                    {heading
                        ? <h1 className="gliding-heading">{heading}</h1>
                        : <h1><TextSkeleton text={name} width={200}/></h1>}
                </section>

                {/* A long name takes two lines, and would push this down. So it waits for the name, and nobody sees it move. */}
                <section key={name ? "upload" : "upload-loading"}>
                    {name ? <FileUpload courseTag={tag ?? ""}/> : <div className={styles.uploadSkeleton}>
                        <Skeleton width={150} height={18}/>
                        <div className={styles.uploadSkeletonBox}/>
                        <Skeleton width={130} height={38} borderRadius={19}/>
                    </div>}
                </section>

                <section key={name ? "files" : "files-loading"} className={styles.fileList}>
                    <div className={styles.fileListHeader}>
                        <h2>{name ? "Files" : <Skeleton width={60}/>}</h2>
                        <span style={{width: "40px"}}><Skeleton/></span>
                    </div>
                    <div className={styles.fileGrid}>
                        {Array.from({length: Math.max(4, rowsToKeepPlace)}, (_, index) => <FileSkeleton key={index}/>)}
                    </div>
                </section>

            </div>
        )
    }

    if (course === null) {
        return (
            <div className={styles.coursePage}>
                <PageMetadata
                    title="Course Not Found · SpaceRead"
                    description="The requested UAEU course could not be found on SpaceRead."
                    noIndex
                />
                <BackArrow text={"Course"}/>
                <CourseNotFound code={tag ?? ""} courses={result?.others ?? []}/>
            </div>
        )
    }

    const fileCount = course.files.length;

    return (
        <div key={tag} className={styles.coursePage}>
            <PageMetadata {...coursePageText(course)}/>
            <BackArrow text={"Course"}/>
            <section className={styles.courseInfoHead}>
                <h2>{course.tag}</h2>
                <h1 className="gliding-heading">{course.name}</h1>
            </section>

            <section key="upload">
                <FileUpload courseTag={course.tag}/>
            </section>

            <section key="files" className={styles.fileList}>
                <div className={styles.fileListHeader}>
                    <h2>Files</h2>
                    <span>{fileCount} {fileCount === 1 ? "file" : "files"}</span>
                </div>
                {fileCount > 0 ? (
                    <div className={styles.fileGrid}>
                        {course.files.map((value, index) => (
                            <File key={index} {...value}/>
                        ))}
                    </div>
                ) : <p className={fileStyles.emptyState}>{"No files yet."}</p>}
            </section>

        </div>
    );
}

