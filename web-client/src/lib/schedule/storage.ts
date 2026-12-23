import type {Campus} from "./eligibility.ts";
import type {Preferences} from "./search.ts";

export type PlannerStep = "start" | "week";

/** What a week was built from. */
export type Answers = Pick<PlannerState, "campus" | "degree" | "since" | "track" | "minor" | "passed" | "credits">;

/** What a student told the planner. It only ever stays on their device. */
export interface PlannerState {
    step: PlannerStep;
    degree: string | null;
    /** The academic year the student was admitted in, which decides their requirements. */
    since: number | null;
    /** The concentration, for degrees that have them. Null until the student says, and empty when they haven't decided. */
    track: string | null;
    /** The minor, for degrees that need one. Null and empty mean the same as for the concentration. */
    minor: string | null;
    campus: Campus | null;
    /** Null when the student hasn't said. */
    passed: string[] | null;
    /** The term the selected courses are for. */
    term: string | null;
    selected: string[];
    /** The color of each selected course, so it stays the same when others change. */
    colors: Record<string, number>;
    /** How many credit hours the student wants to take. */
    credits: number;
    preferences: Preferences;
    /** The answers that the selected courses are for. */
    built: Answers | null;
    /** CRNs of the sections that were already added in UAEU registration. */
    registered: string[];
}

const STORAGE_KEY = "schedulePlanner";

export const EMPTY_PLANNER: PlannerState = {
    step: "start",
    degree: null,
    since: null,
    track: null,
    minor: null,
    campus: null,
    passed: null,
    term: null,
    selected: [],
    colors: {},
    credits: 12,
    preferences: {},
    built: null,
    registered: [],
};

export function loadPlanner(): PlannerState {
    try {
        const saved: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "null");
        if (saved && typeof saved === "object") {
            const state = {...EMPTY_PLANNER, ...saved};
            if (Array.isArray(state.selected) && (state.passed === null || Array.isArray(state.passed))) {
                // Earlier versions had more steps.
                return {...state, step: state.step === "week" ? "week" : "start"};
            }
        }
    } catch {
        // Storage can be blocked or hold something unreadable. Start over.
    }
    return EMPTY_PLANNER;
}

export function savePlanner(state: PlannerState) {
    try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
        // Planning still works, it just won't be remembered.
    }
}
