import type {CourseItem} from "../typed/searchbox.ts";
import {isOneTypoAway} from "./typos.ts";

const SHOWN = 5;

// Without the spaces and dashes that some people put in a code.
const plain = (code: string) => code.toUpperCase().replace(/[^A-Z0-9]/g, "");
const subjectOf = (code: string) => plain(code).match(/^[A-Z]+/)?.[0];

/** The course that somebody means by a code written differently, like "comp-370" for COMP370. */
export function courseWithSameCode(courses: CourseItem[], code: string) {
    return courses.find(({tag}) => plain(tag) !== "" && plain(tag) === plain(code)
        // It would be the page that was just not found.
        && tag.toUpperCase() !== code.toUpperCase());
}

/** What to offer for a code that doesn't exist: the courses it could be a typo of, and then others in its subject. */
export function similarCourses(courses: CourseItem[], code: string) {
    // The courses come with the most viewed first, and stay in that order.
    const others = courses.filter(({tag}) => plain(tag) !== plain(code));
    const typos = others.filter(({tag}) => isOneTypoAway(plain(tag), plain(code)));
    const subject = subjectOf(code);
    const sameSubject = others.filter(({tag}) => subject && subjectOf(tag) === subject);
    return [...new Set([...typos, ...sameSubject])].slice(0, SHOWN);
}
