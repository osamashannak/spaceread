import type {ReviewAPI} from "../typed/professor.ts";

export interface ReviewFilter {
    stars: number | null;
    // A course code, or "" for every course.
    course: string;
}

export interface CourseChoice {
    tag: string;
    name: string;
    count: number;
}

export const NO_FILTER: ReviewFilter = {stars: null, course: ""};
export const STAR_LEVELS = [5, 4, 3, 2, 1];

export function starsOf(review: ReviewAPI) {
    return Math.min(5, Math.max(1, Math.round(review.score)));
}

export function courseOf(review: ReviewAPI) {
    return (review.course_taken ?? "").trim().toUpperCase();
}

export function countByStars(reviews: ReviewAPI[]) {
    const counts = new Map<number, number>(STAR_LEVELS.map((stars) => [stars, 0]));
    reviews.forEach((review) => counts.set(starsOf(review), counts.get(starsOf(review))! + 1));
    return counts;
}

// The courses students named, most reviewed first. Many reviews don't name one.
export function courseChoices(reviews: ReviewAPI[]): CourseChoice[] {
    const choices = new Map<string, CourseChoice>();

    reviews.forEach((review) => {
        const tag = courseOf(review);
        if (!tag) return;

        const choice = choices.get(tag) ?? {tag, name: tag, count: 0};
        choice.count++;
        choice.name = review.course_name?.trim() || choice.name;
        choices.set(tag, choice);
    });

    return [...choices.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
}

export function filterReviews(reviews: ReviewAPI[], filter: ReviewFilter) {
    if (filter.stars === null && !filter.course) return reviews;

    return reviews.filter((review) =>
        (filter.stars === null || starsOf(review) === filter.stars)
        && (!filter.course || courseOf(review) === filter.course)
    );
}

export function averageScore(reviews: ReviewAPI[]) {
    return reviews.reduce((total, review) => total + review.score, 0) / reviews.length;
}
