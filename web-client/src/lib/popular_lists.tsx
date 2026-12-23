import type {ReactNode} from "react";
import {getPopularCourseFiles, type CourseWithFiles} from "../api/course.ts";
import {getPopularProfessors} from "../api/professor.ts";
import FileIcon from "../components/file_icon.tsx";
import type {ProfessorSummaryAPI} from "../typed/professor.ts";
import {pluralize} from "../utils.tsx";
import {universities} from "./universities.ts";

// The lists of professors and files shown beside a page and on the search pages.
export type Item = { to: string, name: string, detail: string, value: ReactNode };
export type List = { title: string, items: Item[] };

export const professorItems = (professors: ProfessorSummaryAPI[], detail: (professor: ProfessorSummaryAPI) => string): Item[] =>
    professors.map((professor) => ({
        to: `/professor/${professor.email}`,
        name: professor.name,
        detail: detail(professor),
        value: professor.score.toFixed(1),
    }));

export const fileItems = (courses: CourseWithFiles[]): Item[] => courses.map(({tag, name, files}) => ({
    to: `/course/${tag}`, name, detail: `${files} ${pluralize(files, "file")}`, value: <FileIcon/>
}));

export async function popularProfessors(university: string, except?: string): Promise<List> {
    const shortName = universities.find(({name}) => name === university)?.shortName ?? university;
    const professors = (await getPopularProfessors(university)).filter(({email}) => email !== except);
    return {title: `Popular at ${shortName}`, items: professorItems(professors, ({college}) => college).slice(0, 5)};
}

export async function popularFiles(count = 3): Promise<List> {
    return {title: "Most downloaded this week", items: fileItems(await getPopularCourseFiles()).slice(0, count)};
}
