import type {ComponentType} from "react";
import type {Catalogs} from "./schedule/opening.ts";

// How long to stay on the page before, so the planner opens complete instead of empty.
const PATIENCE_MS = 1000;

let page: ComponentType | undefined;

/** The planner, once its code is here. */
export const loadedPlanner = () => page;

// Only students who plan need its code.
export const importPlanner = async () => {
    const module = await import("../pages/schedule_maker.tsx");
    page = module.default;
    return module;
};

/** Gets the planner ready before it opens. Undefined when that takes too long, and the planner loads the rest itself. */
export async function openPlanner(): Promise<Catalogs> {
    const ready = Promise.all([import("./schedule/opening.ts").then(({prepare}) => prepare()), importPlanner()]).then(([catalogs]) => catalogs);
    const late = new Promise<undefined>((resolve) => setTimeout(resolve, PATIENCE_MS));
    return Promise.race([ready, late]).catch(() => undefined);
}

/** For links to the planner, so it's often ready by the time they are clicked. */
export const plannerLink = {to: "/schedule", viewTransition: true, onPointerEnter: () => void openPlanner()};
