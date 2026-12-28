import type {ProfessorItem} from "../typed/searchbox.ts";
import {isMemorial} from "./memorial_professors.ts";
import {isOneTypoAway} from "./typos.ts";

const SHOWN = 5;
// More than any number of shared words can add up to.
const SAME_NAME = 100;

const beforeAt = (email: string) => email.split("@")[0].trim().toLowerCase();
const plain = (text: string) => text.normalize("NFD").toLowerCase().replace(/[^a-z]/g, "");

/** The professor that somebody means by an address with a wrong ending, like "amer.ibrahim@uaeu.ac.a". */
export function professorWithSameEmail(professors: ProfessorItem[], email: string) {
    return professors.find((professor) => beforeAt(professor.email) === beforeAt(email)
        // It would be the page that was just not found.
        && professor.email.toLowerCase() !== email.toLowerCase());
}

/** What to offer for an address that doesn't exist: the professors it could be a typo of, and then others with the same names. */
export function similarProfessors(professors: ProfessorItem[], email: string) {
    const name = plain(beforeAt(email));
    const words = wordsOf(beforeAt(email));
    // "mfayyad" is often an initial and a last name.
    const lastName = words.length === 1 ? wordsOf(words[0].slice(1)) : [];

    const scoreOf = (professor: ProfessorItem) => {
        const names = [plain(beforeAt(professor.email)), plain(professor.name)];
        if (name.length > 3 && names.some((other) => isOneTypoAway(other, name))) return SAME_NAME;

        const others = [...wordsOf(professor.name), ...wordsOf(beforeAt(professor.email))];
        const score = (word: string) => Math.max(0, ...others.map((other) => similarity(other, word)));
        return Math.max(sum(words.map(score)), sum(lastName.map(score)));
    };

    return professors
        .filter((professor) => professor.email.toLowerCase() !== email.toLowerCase() && !isMemorial(professor.email))
        .map((professor) => ({professor, score: scoreOf(professor)}))
        .filter(({score}) => score > 0)
        // The professors come with the most viewed first, and stay in that order when they're as similar.
        .sort((a, b) => b.score - a.score)
        .slice(0, SHOWN)
        .map(({professor}) => professor);
}

const sum = (numbers: number[]) => numbers.reduce((total, number) => total + number, 0);

// Without initials, and without the "al" that some people write apart and others don't.
function wordsOf(text: string) {
    return text.normalize("NFD").toLowerCase().replace(/\p{M}/gu, "").split(/[^a-z]+/)
        .map((word) => word.replace(/^[ae]l(?=.{4})/, ""))
        .filter((word) => word.length > 2);
}

function similarity(a: string, b: string) {
    if (a === b) return 2;
    // In short names, one letter often makes another name.
    return Math.min(a.length, b.length) > 4 && isOneTypoAway(a, b) ? 1 : 0;
}
