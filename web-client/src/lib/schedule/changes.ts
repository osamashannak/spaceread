import type {Choice} from "./choices.ts";
import {listNames} from "./format.ts";
import type {Schedule} from "./planner.ts";

/** When a choice meets, to tell whether it moved. */
export const timesOf = (choice: Choice) => choice.classes.map(({day, start, end}) => `${day} ${start} ${end}`).sort().join();

/** Says what adjusting a schedule did, such as "Moved GEIS101 and MATH105". */
export function describeChange(before: Schedule, after: Schedule): string {
    const previous = new Map(before.choices.map((choice) => [choice.course, choice]));
    const changed = (differs: (choice: Choice, old: Choice) => boolean) => after.choices
        .filter((choice) => {
            const old = previous.get(choice.course);
            return old && differs(choice, old);
        })
        .map(({course}) => course);

    const moved = changed((choice, old) => timesOf(choice) !== timesOf(old));
    if (moved.length) {
        return `Moved ${moved.length > 3 ? `${moved.length} courses` : listNames(moved)}`;
    }
    const switched = changed((choice, old) => choice.main.crn !== old.main.crn);
    if (switched.length) {
        return `New section for ${switched.length > 3 ? `${switched.length} courses` : listNames(switched)}, same times`;
    }
    return "Already the best for that, nothing had to move";
}
