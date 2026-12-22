import {average, type Choice} from "./choices.ts";
import {listNames} from "./format.ts";
import type {Schedule} from "./planner.ts";

/** When a choice meets, to tell whether it moved. */
export const timesOf = (choice: Choice) => choice.classes.map(({day, start, end}) => `${day} ${start} ${end}`).sort().join();

/** Says what a change did to the week, such as "Now with no early starts, but more days on campus". */
export function describeChange(before: Schedule, after: Schedule): string {
    const better: string[] = [];
    const worse: string[] = [];
    const compare = (difference: number, gain: string, loss: string) => {
        if (Math.abs(difference) > 0.05) {
            (difference > 0 ? better : worse).push(difference > 0 ? gain : loss);
        }
    };
    compare(before.earlyStarts - after.earlyStarts, after.earlyStarts ? "fewer early starts" : "no early starts", "more early starts");
    compare(before.days.length - after.days.length, "fewer days on campus", "more days on campus");
    compare(Math.round(before.waiting) - Math.round(after.waiting), after.waiting ? "less waiting" : "no long waits", "more waiting");
    compare(quality(after) - quality(before), "better professors", "lower-rated professors");

    // Three things at most, so it fits in two lines. The buttons show the rest.
    if (better.length) {
        worse.length = Math.min(worse.length, 2);
        better.length = Math.min(better.length, 3 - worse.length);
        return `Now with ${listNames(better)}${worse.length ? `, but ${listNames(worse)}` : ""}`;
    }
    if (worse.length) {
        worse.length = Math.min(worse.length, 3);
        return `That means ${listNames(worse)}`;
    }
    const previous = new Map(before.choices.map((choice) => [choice.course, choice]));
    const moved = after.choices.filter((choice) => {
        const old = previous.get(choice.course);
        return old && timesOf(old) !== timesOf(choice);
    }).map(({course}) => course);
    return moved.length ? `Moved ${moved.length > 3 ? `${moved.length} courses` : listNames(moved)}` : "Nothing had to move";
}

/** Uses the scores that courses are compared by, so a professor with one review doesn't mislead. */
const quality = ({choices}: Schedule) => average(choices.map(({fairScore}) => fairScore)) ?? 0;
