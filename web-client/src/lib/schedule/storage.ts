import type {Campus} from "./eligibility.ts";
import type {Preferences} from "./search.ts";

export type PlannerStep = "welcome" | "setup" | "passed" | "courses" | "schedules";

/** What a student told the planner. It only ever stays on their device. */
export interface PlannerState {
    step: PlannerStep;
    degree: string | null;
    campus: Campus | null;
    /** Null when the student skipped the question. */
    passed: string[] | null;
    /** The term the selected courses are for. */
    term: string | null;
    selected: string[];
    /** The color of each selected course, so it stays the same when others change. */
    colors: Record<string, number>;
    /** How many credit hours the student wants to take. */
    credits: number;
    preferences: Preferences;
    /** CRNs of the sections that were already added in UAEU registration. */
    registered: string[];
}

const STORAGE_KEY = "schedulePlanner";

export const EMPTY_PLANNER: PlannerState = {
    step: "welcome",
    degree: null,
    campus: null,
    passed: null,
    term: null,
    selected: [],
    colors: {},
    credits: 12,
    preferences: {},
    registered: [],
};

export function loadPlanner(): PlannerState {
    try {
        const saved: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "null");
        if (saved && typeof saved === "object") {
            const state = {...EMPTY_PLANNER, ...saved};
            if (Array.isArray(state.selected) && (state.passed === null || Array.isArray(state.passed))) {
                return state;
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
