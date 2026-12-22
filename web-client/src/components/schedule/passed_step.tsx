import {useMemo} from "react";
import styles from "../../styles/pages/schedule_maker.module.scss";
import card from "../../styles/components/schedule/credit_goal.module.scss";
import AnimatedNumber from "./animated_number.tsx";
import {courseLevel} from "../../lib/schedule/needs.ts";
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

    const creditHours = listed.reduce((sum, tag) => sum + catalog.courses[tag][1], 0);

    return (
        <section className={styles.panel}>
            <div className={styles.side}>
                <h2 className={styles.heading}>What's done already?</h2>
                <p className={styles.intro}>Tap what you passed or are taking now.</p>
                <div className={`${card.card} ${styles.wideOnly}`}>
                    <p className={card.total}><strong><AnimatedNumber value={creditHours}/></strong> of {degree.credits} credits</p>
                    <div className={card.meter}><span style={{width: `${Math.min(100, creditHours / degree.credits * 100)}%`}}/></div>
                </div>
            </div>

            <div className={styles.content}>
                {groups.map(({title, open, courses}) => {
                    const count = courses.filter((tag) => done.has(tag)).length;
                    const all = count === courses.length;
                    return (
                        <details key={title} className={styles.group} open={open}>
                            <summary>{title}<span className={styles.count} data-active={count > 0}>{count}/{courses.length}</span></summary>
                            <div className={styles.pills}>
                                {courses.length > 1 && (
                                    <button type="button" className={styles.allPill} onClick={() => toggle(courses, !all)}>
                                        {all ? "Clear" : "All of these"}
                                    </button>
                                )}
                                {courses.map((tag) => (
                                    <button key={tag} type="button" className={styles.donePill} aria-pressed={done.has(tag)}
                                            onClick={() => toggle([tag], !done.has(tag))}>
                                        {catalog.courses[tag][0] || tag} <small>{tag}</small>
                                    </button>
                                ))}
                            </div>
                        </details>
                    );
                })}

                <div className={styles.tray}>
                    <button type="button" className={styles.primaryButton} onClick={onNext}>
                        {listed.length ? (
                            <><span className={styles.phoneOnly}><AnimatedNumber value={creditHours}/> credits done, next</span><span className={styles.wideOnly}>Next</span></>
                        ) : "Nothing yet, next"}
                    </button>
                    <button type="button" className={styles.linkButton} onClick={onSkip}>Skip this</button>
                </div>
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
    const names = ["", "First year", "Second year", "Third year", "Fourth year and up"];
    const groups = [1, 2, 3, 4].map((level) => ({title: names[level], open: level <= 2, courses: requiredOnce.filter((tag) => yearOf(tag) === level)}));
    groups.splice(1, 0, {title: "General education", open: false, courses: unseen(general)});
    groups.push({title: "Electives", open: false, courses: unseen(electives)}, {title: "Concentrations", open: false, courses: unseen(tracks)});
    return groups
        .map((group) => ({...group, courses: group.courses.sort((a, b) => a.localeCompare(b))}))
        .filter(({courses}) => courses.length);
}
