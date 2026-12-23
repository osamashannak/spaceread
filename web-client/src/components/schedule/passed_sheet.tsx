import {useMemo} from "react";
import styles from "../../styles/pages/schedule_maker.module.scss";
import Icon from "./icon.tsx";
import Sheet from "./sheet.tsx";
import {alternativesIn, courseLevel} from "../../lib/schedule/needs.ts";
import {isPlaceholder, placeholdersOf} from "../../lib/schedule/open_courses.ts";
import type {Degree, DegreeCatalog} from "../../typed/degree.ts";

type PassedSheetProps = {
    degree: Degree;
    catalog: DegreeCatalog;
    /** Null while the student hasn't said. */
    passed: string[] | null;
    onChange: (passed: string[]) => void;
    closing: boolean;
    onClose: () => void;
};

interface CourseGroup {
    title: string;
    courses: string[];
    /** Nobody takes all of these. */
    optional?: boolean;
}

/** Asks for the courses that are done, a whole level at a time or one by one. */
export default function PassedSheet({degree, catalog, passed, onChange, closing, onClose}: PassedSheetProps) {
    const groups = useMemo(() => groupCourses(degree), [degree]);
    const alternatives = useMemo(() => alternativesIn(degree, catalog), [degree, catalog]);
    const done = new Set(passed ?? []);
    const listed = groups.flatMap(({courses}) => courses).filter((tag) => done.has(tag));

    const toggle = (tags: string[], add: boolean) => {
        const next = new Set(passed ?? []);
        tags.forEach((tag) => add ? next.add(tag) : next.delete(tag));
        onChange(Array.from(next));
    };

    const creditHours = listed.reduce((sum, tag) => sum + catalog.courses[tag][1], 0);

    return (
        <Sheet title="What have you finished?" subtitle={`${Math.min(creditHours, degree.credits)} of ${degree.credits} credits`} closing={closing} onClose={onClose}>
            <div className={styles.groups}>
                {groups.map(({title, courses, optional}) => {
                    const count = courses.filter((tag) => done.has(tag)).length;
                    // One course is enough where the degree asks for either.
                    const needed = courses.filter((tag, i) => done.has(tag) || !alternatives.some((options) =>
                        options.includes(tag) && options.some((other) => done.has(other) || courses.slice(0, i).includes(other))));
                    const all = count === needed.length;
                    return (
                        <div key={title} className={styles.group}>
                            {!optional && (
                                <button type="button" className={styles.tickAll} role="checkbox" aria-checked={all || (count > 0 && "mixed")}
                                        aria-label={`All ${title}`} onClick={() => toggle(all ? courses : needed, !all)}>
                                    <span className={styles.mark}><Icon name={all || !count ? "check" : "minus"}/></span>
                                </button>
                            )}
                            <details>
                                <summary><Icon name="chevron"/>{title}</summary>
                                <div className={styles.options}>
                                    {courses.map((tag) => (
                                        <button key={tag} type="button" className={styles.option} aria-pressed={done.has(tag)}
                                                onClick={() => toggle([tag], !done.has(tag))}>
                                            <span className={styles.mark}><Icon name="check" size={14}/></span>
                                            <span>{catalog.courses[tag][0] || tag} {!isPlaceholder(tag) && <small>{tag}</small>}</span>
                                        </button>
                                    ))}
                                </div>
                            </details>
                        </div>
                    );
                })}
            </div>
            <div className={styles.sheetEnd}>
                <button type="button" className={styles.primaryButton} onClick={() => {
                    onChange(passed ?? []);
                    onClose();
                }}>{listed.length ? "Done" : "Nothing yet, I'm new"}</button>
            </div>
        </Sheet>
    );
}

/** Puts required courses first, by level. Not everyone takes them in the same year. */
function groupCourses(degree: Degree): CourseGroup[] {
    const seen = new Set<string>();
    const unseen = (tags: string[]) => tags.filter((tag) => !seen.has(tag) && seen.add(tag));
    const required: string[] = [];
    const general: string[] = [];
    const tracks: string[] = [];
    const electives: string[] = [];
    for (const group of degree.groups) {
        for (const block of group.blocks) {
            if (group.track) {
                tracks.push(...block.courses);
            } else if (group.title === "General Education") {
                general.push(...block.courses);
            } else if (/elective/i.test(group.title) || group.hours !== undefined) {
                electives.push(...block.courses);
            } else {
                required.push(...block.courses);
            }
        }
    }

    const requiredOnce = unseen(required);
    const levelOf = (tag: string) => Math.max(1, Math.min(4, courseLevel(tag)));
    const groups: CourseGroup[] = [1, 2, 3, 4].map((level) => ({
        title: level === 4 ? "400-level and up" : `${level}00-level courses`,
        courses: requiredOnce.filter((tag) => levelOf(tag) === level),
    }));
    groups.splice(1, 0, {title: "General education", optional: true, courses: unseen(general)});
    groups.push({title: "Electives", optional: true, courses: unseen(electives)}, {title: "Concentrations", optional: true, courses: unseen(tracks)});
    const open = degree.groups.flatMap(({blocks}) => blocks).filter((block) => placeholdersOf(block).length);
    groups.push({title: open.map(({title}, i) => i ? title.toLowerCase() : title).join(" and "), optional: true, courses: open.flatMap(placeholdersOf)});
    return groups
        .map((group) => ({...group, courses: group.courses.sort((a, b) => a.localeCompare(b))}))
        .filter(({courses}) => courses.length);
}
