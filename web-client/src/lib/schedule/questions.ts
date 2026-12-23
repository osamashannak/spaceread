import type {Degree, DegreeCatalog} from "../../typed/degree.ts";
import type {PlannerState} from "./storage.ts";
import {minorsFor, tracksOf} from "./tracks.ts";

/** What the first screen asks, in this order. The rest of the questions depend on the ones before. */
const QUESTIONS = ["campus", "since", "major", "track", "minor", "passed"] as const;

export type Question = typeof QUESTIONS[number];

/** The first question that still needs an answer, or null when a week can be built. */
export function nextQuestion(
    {campus, since, track, minor, passed}: Pick<PlannerState, "campus" | "since" | "track" | "minor" | "passed">,
    major: Degree | undefined,
    catalog: DegreeCatalog | undefined,
): Question | null {
    const open: Record<Question, boolean> = {
        campus: !campus,
        since: !since,
        major: !major,
        track: track === null && major !== undefined && tracksOf(major).length > 0,
        minor: minor === null && major !== undefined && catalog !== undefined && minorsFor(major, catalog).length > 0,
        passed: !passed,
    };
    return QUESTIONS.find((question) => open[question]) ?? null;
}

/** A question can only be answered after the ones before it. The first one can always wait. */
export function reachable(question: Question, next: Question | null): Question {
    return next && next !== "campus" && QUESTIONS.indexOf(next) < QUESTIONS.indexOf(question) ? next : question;
}
