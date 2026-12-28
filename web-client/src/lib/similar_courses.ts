import type {CourseItem} from "../typed/searchbox.ts";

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

/** Whether one character is different, missing or extra, or two next to each other are swapped. */
function isOneTypoAway(a: string, b: string) {
    if (a.length < b.length) [a, b] = [b, a];
    if (a.length - b.length > 1) return false;

    let start = 0;
    while (start < b.length && a[start] === b[start]) start++;

    const restOfA = a.slice(start);
    const restOfB = b.slice(start);
    if (a.length > b.length) return restOfA.slice(1) === restOfB;
    return restOfA.slice(1) === restOfB.slice(1)
        || (restOfA[0] === restOfB[1] && restOfA[1] === restOfB[0] && restOfA.slice(2) === restOfB.slice(2));
}
