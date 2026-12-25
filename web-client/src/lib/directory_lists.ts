import {getCoursesList} from "../api/course.ts";
import {getCollegeProfessors} from "../api/professor.ts";
import type {SubjectIconName} from "../components/subject_icon.tsx";
import type {ProfessorSummaryAPI} from "../typed/professor.ts";
import {pluralize} from "../utils.tsx";

// The cards on the search pages: professors by college, and courses by subject.
export type Row = { to: string, name: string, value: string, detail?: string };
export type Group = { name: string, icon: SubjectIconName, note?: string, rows: Row[] };

export const ROWS_SHOWN = 3;

// The first match counts, so "Humanities and Social Sciences" isn't taken for a college of science.
const collegeIcons: [RegExp, SubjectIconName][] = [
    [/humanities|arts|social|language|architecture|design/i, "columns"],
    [/agricultur|veterinary|food|environment/i, "sprout"],
    [/medic|health|nurs|pharm|dent/i, "stethoscope"],
    [/sharia|islamic|interdisciplinary/i, "book"],
    [/business|economics|management|finance/i, "briefcase"],
    [/comput|information|technolog|software/i, "monitor"],
    [/engineering/i, "cog"],
    [/law/i, "scale"],
    [/education/i, "school"],
    [/math|statistic/i, "sigma"],
    [/physics/i, "atom"],
    [/biolog/i, "dna"],
    [/chemi|science/i, "flask"],
];

export function groupByCollege(professors: ProfessorSummaryAPI[]): Group[] {
    const colleges = new Map<string, ProfessorSummaryAPI[]>();
    for (const professor of professors) {
        colleges.set(professor.college, [...colleges.get(professor.college) ?? [], professor]);
    }

    return [...colleges].map(([name, best]) => ({
        name,
        icon: collegeIcons.find(([words]) => words.test(name))?.[1] ?? "cap",
        // They come with the best first, where many good reviews beat a few perfect ones. Of those shown, the
        // highest rating goes on top.
        rows: [...best.slice(0, ROWS_SHOWN).sort((a, b) => b.score - a.score), ...best.slice(ROWS_SHOWN)]
            .map((professor) => ({
                to: `/professor/${professor.email}`,
                name: professor.name,
                value: professor.score.toFixed(1),
                detail: `${professor.reviews_count} ${pluralize(professor.reviews_count, "review")}`,
            })),
    }));
}

const subjects: [code: string, name: string, icon: SubjectIconName][] = [
    ["MATH", "Mathematics", "sigma"],
    ["PHYS", "Physics", "atom"],
    ["CHEM", "Chemistry", "flask"],
    ["BIOC", "Biology", "dna"],
    ["CSBP", "Computer Science", "code"],
    ["STAT", "Statistics", "chart"],
    ["ECON", "Economics", "trend"],
    ["ACCT", "Accounting", "calculator"],
    ["PSYC", "Psychology", "brain"],
    ["CURR", "Education", "school"],
];

// The courses come with the most viewed first, and stay in that order.
export function groupBySubject(courses: { tag: string, name: string }[]): Group[] {
    return subjects.map(([code, name, icon]) => {
        const rows = courses
            .filter(({tag}) => tag.startsWith(code) && /^\d/.test(tag.slice(code.length)))
            .map((course) => ({to: `/course/${course.tag}`, name: course.name.trim(), value: course.tag}));
        return {name, icon, note: `${rows.length} ${pluralize(rows.length, "course")}`, rows};
    }).filter(({rows}) => rows.length > 0);
}

export const collegeGroups = async (university: string) => groupByCollege(await getCollegeProfessors(university));
export const subjectGroups = async () => groupBySubject(await getCoursesList() ?? []);
