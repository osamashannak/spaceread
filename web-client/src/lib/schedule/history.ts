import type {PlannerState} from "./storage.ts";

/** Everything that undo and redo bring back. */
export type Week = Pick<PlannerState, "selected" | "colors" | "preferences">;

export interface History {
    /** Oldest first. */
    past: Week[];
    /** What was undone, next one last. */
    future: Week[];
}

export const NO_HISTORY: History = {past: [], future: []};

// More steps than anyone takes back.
const LIMIT = 50;

const weekOf = ({selected, colors, preferences}: Week): Week => ({selected, colors, preferences});

const sameWeek = (a: Week, b: Week) => JSON.stringify([a.selected, a.preferences]) === JSON.stringify([b.selected, b.preferences]);

/** Remembers a week that is about to change. A new change can't be combined with what was undone. */
export const remember = (history: History, before: Week, after: Week): History =>
    sameWeek(before, after) ? history : {past: [...history.past, weekOf(before)].slice(-LIMIT), future: []};

/** The week before the last change, or null when nothing changed yet. */
export function undo({past, future}: History, current: Week): {week: Week; history: History} | null {
    const week: Week | undefined = past[past.length - 1];
    return week ? {week, history: {past: past.slice(0, -1), future: [...future, weekOf(current)]}} : null;
}

/** The week that was last undone, or null when there is none. */
export function redo({past, future}: History, current: Week): {week: Week; history: History} | null {
    const week: Week | undefined = future[future.length - 1];
    return week ? {week, history: {past: [...past, weekOf(current)], future: future.slice(0, -1)}} : null;
}
