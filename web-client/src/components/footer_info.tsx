import {useEffect, useState} from "react";
import Skeleton from "react-loading-skeleton";
import {Link, useLocation} from "react-router-dom";
import styles from "../styles/components/global/footer.module.scss";
import {getCoursesWithFiles} from "../api/course.ts";
import {getAlternativeProfessors, getCourseProfessors} from "../api/professor.ts";
import {useChosenUniversity} from "../lib/chosen_university.ts";
import {summarizeGrades, type GradeShare} from "../lib/grades.ts";
import {isMemorial} from "../lib/memorial_professors.ts";
import {fileItems, popularFiles, popularProfessors, professorItems, type List} from "../lib/popular_lists.tsx";
import {universities} from "../lib/universities.ts";
import {useAppSelector} from "../redux/hooks.ts";
import {pluralize} from "../utils.ts";

const UAEU = universities[0].name;
const LONG = 5;
const SHORT = 3;

async function professorLists(email: string, courses: string[]): Promise<List[]> {
    if (courses.length === 0) return [];

    const [others, files] = await Promise.all([getAlternativeProfessors(email), getCoursesWithFiles(courses)]);
    return [
        {title: "Others who teach these courses", items: professorItems(others, ({course_name}) => course_name ?? "").slice(0, SHORT)},
        {title: "Files for these courses", items: fileItems(files).slice(0, SHORT)},
    ];
}

async function courseLists(course: string): Promise<List[]> {
    const professors = await getCourseProfessors(course);
    return [{
        title: `Who teaches ${course}`,
        items: professorItems(professors, ({reviews_count}) => `${reviews_count} ${pluralize(reviews_count, "review")}`).slice(0, LONG)
    }];
}

function Grades({shares}: { shares: GradeShare[] }) {
    return (
        <section className={styles.block}>
            <h2>Grades students got</h2>
            <ul className={styles.grades}>
                {shares.map(({grade, percent}) => (
                    <li key={grade} data-grade={grade} style={{flexGrow: percent}}>
                        <span className={styles.srOnly}>{Math.round(percent)}% got </span>{grade}
                    </li>
                ))}
            </ul>
        </section>
    );
}

// Takes up the room of the lists that usually come here, so nothing moves when they do.
function Placeholder({rows, withGrades}: { rows: number[], withGrades: boolean }) {
    return (
        <div className={styles.info} data-placeholder aria-hidden="true">
            {withGrades && <section className={styles.block}>
                <h2><Skeleton width={160}/></h2>
                <Skeleton height={34} borderRadius={6}/>
            </section>}
            {rows.map((count, list) => (
                <section key={list} className={styles.block}>
                    <h2><Skeleton width={200}/></h2>
                    {Array.from({length: count}, (_, row) => (
                        <div key={row} className={styles.item}>
                            <span className={styles.tile}/>
                            <span className={styles.itemName}>
                                <strong><Skeleton width={130 + row * 37 % 60}/></strong>
                                <Skeleton width={90}/>
                            </span>
                        </div>
                    ))}
                </section>
            ))}
        </div>
    );
}

type Info = { grades: GradeShare[] | null, lists: List[] };

// Kept until the site is closed, so going back shows a page's lists right away.
const loaded = new Map<string, Info>();

// What helps on the page beside it. For a professor: the grades they gave, who else teaches the same courses, and
// files for them. For a course: who teaches it. Elsewhere: what others are reading and downloading.
function PageInfo() {
    const {pathname} = useLocation();
    const [, section, id] = pathname.split("/");
    const lastProfessor = useAppSelector((state) => state.professor.professor);
    const chosen = useChosenUniversity().name;
    const [, setLoadedCount] = useState(0);
    const [lastPage, setLastPage] = useState("");

    const onProfessor = section === "professor" && Boolean(id);
    const course = section === "course" && id ? decodeURIComponent(id).toUpperCase() : "";
    // Whoever searches for courses is after files, so those come first there.
    const onCourseSearch = section === "course" && !course;
    // Right after going from one professor to another, it's still the one before.
    const isThisProfessor = lastProfessor?.email.toLowerCase() === decodeURIComponent(id ?? "").toLowerCase();
    const professor = lastProfessor && !isThisProfessor ? undefined : lastProfessor;
    // A professor who couldn't be loaded can still arrive after trying again, and has their own lists then.
    const page = onProfessor && professor === null ? `${pathname.toLowerCase()} unavailable`
        : onProfessor || course ? pathname.toLowerCase() : chosen;
    const isLoaded = loaded.has(page);
    // Until the professor is known, neither are their courses.
    const isWaiting = onProfessor && professor === undefined;

    useEffect(() => {
        if (isLoaded || isWaiting) return;

        let active = true;
        (async () => {
            const hasItems = ({items}: List) => items.length > 0;
            const teacher = onProfessor ? professor : null;
            const own = course ? await courseLists(course)
                : teacher ? await professorLists(teacher.email, teacher.courses) : [];
            const useful = own.filter(hasItems);
            const lists = useful.length > 0 ? useful : (await Promise.all([
                popularProfessors(teacher?.university ?? chosen, teacher?.email),
                // Only UAEU has files, and on a course's page nobody is after another course's.
                ...(!onProfessor && !course && chosen === UAEU ? [popularFiles()] : []),
            ])).filter(hasItems);
            if (!active) return;

            // Everything at once: lists that come one after the other would push each other down.
            loaded.set(page, {grades: teacher ? summarizeGrades(teacher.reviews) : null, lists});
            setLoadedCount((count) => count + 1);
        })();
        return () => {
            active = false;
        };
    }, [isLoaded, isWaiting, page, onProfessor, course, professor, chosen]);

    useEffect(() => {
        if (isLoaded) setLastPage(page);
    }, [isLoaded, page]);

    // Another university only changes the list, so the last one stays until then.
    const isOtherUniversity = !onProfessor && !course && universities.some(({name}) => name === lastPage);
    const shownPage = isLoaded || !isOtherUniversity ? page : lastPage;
    const info = loaded.get(shownPage);

    if (!info) {
        const rows = onProfessor ? [SHORT, SHORT] : course || chosen !== UAEU ? [LONG] : onCourseSearch ? [SHORT, LONG] : [LONG, SHORT];
        return <Placeholder rows={rows} withGrades={onProfessor}/>;
    }

    const lists = onCourseSearch ? [...info.lists].reverse() : info.lists;

    return (
        <div key={section + shownPage} className={styles.info}>
            {info.grades && <Grades shares={info.grades}/>}
            {lists.map(({title, items}) => (
                <section key={title} className={styles.block}>
                    <h2>{title}</h2>
                    {items.map(({to, name, detail, value}) => (
                        <Link key={to} className={styles.item} viewTransition to={to} state={{heading: name}}>
                            <span className={styles.tile}>{value}</span>
                            <span className={styles.itemName}>
                                <strong>{name}</strong>
                                {detail}
                            </span>
                        </Link>
                    ))}
                </section>
            ))}
        </div>
    );
}

export default function FooterInfo() {
    const [, section, id = ""] = useLocation().pathname.split("/");
    // Nothing else is suggested beside a memorial.
    return section === "professor" && isMemorial(decodeURIComponent(id)) ? null : <PageInfo/>;
}
