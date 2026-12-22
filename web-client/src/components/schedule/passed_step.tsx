import {useMemo} from "react";
import styles from "../../styles/pages/schedule_maker.module.scss";
import {courseLevel} from "../../lib/schedule/needs.ts";
import {plural} from "../../lib/schedule/format.ts";
import type {Degree, DegreeCatalog} from "../../typed/degree.ts";

type PassedStepProps = {
    degree: Degree;
    catalog: DegreeCatalog;
    passed: string[];
    onChange: (passed: string[]) => void;
    onNext: () => void;
    onSkip: () => void;
};

interface CourseGroup {
    title: string;
    open: boolean;
    courses: string[];
}

export default function PassedStep({degree, catalog, passed, onChange, onNext, onSkip}: PassedStepProps) {
    const groups = useMemo(() => groupCourses(degree), [degree]);
    const done = new Set(passed);
    const listed = groups.flatMap(({courses}) => courses).filter((tag) => done.has(tag));

    const toggle = (tags: string[], add: boolean) => {
        const next = new Set(passed);
        tags.forEach((tag) => add ? next.add(tag) : next.delete(tag));
        onChange(Array.from(next));
    };

    return (
        <section className={styles.panel}>
            <h2 className={styles.heading}>Which courses are done?</h2>
            <p className={styles.intro}>
                Tick what you've passed or are taking now. An older plan may differ a little.
            </p>

            {groups.map(({title, open, courses}) => {
                const count = courses.filter((tag) => done.has(tag)).length;
                const all = count === courses.length;
                return (
                    <details key={title} className={styles.group} open={open}>
                        <summary>
                            <span>{title}</span>
                            <span className={styles.count}>{count} of {courses.length}</span>
                        </summary>
                        <button type="button" className={styles.linkButton} onClick={() => toggle(courses, !all)}>
                            {all ? "Untick all" : "Tick all"}
                        </button>
                        <ul className={styles.checkList}>
                            {courses.map((tag) => (
                                <li key={tag}>
                                    <label className={styles.checkRow}>
                                        <input type="checkbox" checked={done.has(tag)}
                                               onChange={(event) => toggle([tag], event.target.checked)}/>
                                        <span><strong>{tag}</strong> {catalog.courses[tag][0]}</span>
                                    </label>
                                </li>
                            ))}
                        </ul>
                    </details>
                );
            })}

            <div className={styles.tray}>
                <button type="button" className={styles.linkButton} onClick={onSkip}>Skip this</button>
                <button type="button" className={styles.primaryButton} onClick={onNext}>
                    {listed.length ? `Continue with ${plural(listed.length, "course")}` : "None yet, continue"}
                </button>
            </div>
        </section>
    );
}

/** Puts required courses first, by year, and keeps the long lists of options closed. */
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
    const yearOf = (tag: string) => Math.max(1, Math.min(4, courseLevel(tag)));
    const names = ["", "First-year courses", "Second-year courses", "Third-year courses", "Fourth-year courses and up"];
    const groups = [1, 2, 3, 4].map((level) => ({title: names[level], open: level <= 2, courses: requiredOnce.filter((tag) => yearOf(tag) === level)}));
    groups.splice(1, 0, {title: "General education", open: false, courses: unseen(general)});
    groups.push({title: "Electives", open: false, courses: unseen(electives)}, {title: "Concentrations", open: false, courses: unseen(tracks)});
    return groups
        .map((group) => ({...group, courses: group.courses.sort((a, b) => a.localeCompare(b))}))
        .filter(({courses}) => courses.length);
}
