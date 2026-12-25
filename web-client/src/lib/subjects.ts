import {getCoursesList} from "../api/course.ts";
import type {SubjectIconName} from "../components/subject_icon.tsx";
import type {CourseItem} from "../typed/searchbox.ts";

// The cards on the course search page.
export type Subject = { name: string, icon: SubjectIconName, courses: CourseItem[] };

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
export async function getSubjects(): Promise<Subject[]> {
    const courses = await getCoursesList() ?? [];
    return subjects.map(([code, name, icon]) => ({
        name,
        icon,
        courses: courses.filter(({tag}) => tag.startsWith(code) && /^\d/.test(tag.slice(code.length))),
    })).filter(({courses}) => courses.length > 0);
}
