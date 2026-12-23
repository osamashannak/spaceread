import type {ReviewAPI} from "../typed/professor.ts";

const GRADE_LETTERS = ["A", "B", "C", "D", "F"];
// Fewer than this says more about those students than about the professor.
const MIN_GRADES = 5;

export interface GradeShare {
    grade: string;
    percent: number;
}

// The grades students added to their reviews, leaving out the ones nobody got. Null when there are too few.
export function summarizeGrades(reviews: ReviewAPI[]): GradeShare[] | null {
    const grades = reviews.map((review) => (review.grade_received ?? "").trim().toUpperCase())
        .filter((grade) => GRADE_LETTERS.includes(grade));
    if (grades.length < MIN_GRADES) return null;

    return GRADE_LETTERS
        .map((grade) => ({grade, percent: 100 * grades.filter((other) => other === grade).length / grades.length}))
        .filter(({percent}) => percent > 0);
}
