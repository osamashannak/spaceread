import {getDegreeCatalog, getScheduleCatalog, getScheduleSections} from "../../api/schedule.ts";
import {getTwemojiSvgUrl} from "../../twemoji_config.ts";
import {emojiFromCode} from "../emoji.ts";
import {hasSystemEmoji} from "../system_emoji.ts";
import {CURRENT_CATALOG, updateCodes, withoutInternships} from "./catalogs.ts";
import {withPlaceholders} from "./open_courses.ts";
import {loadPlanner} from "./storage.ts";
import {withFullTitles} from "./titles.ts";

// The emojis each screen shows as it opens.
const EMOJIS = {
    start: ["1fa84", "1f634", "23f3", "1f6cb"],
    week: ["1fa84", "1f634", "23f3", "1f6cb", "2b50", "1f3d6", "1f60e"],
};
// Long enough for classes that are here already, and too short to notice.
const MOMENT_MS = 50;
// Browsers can forget pictures that nothing uses.
const pictures = new Map<string, HTMLImageElement>();

/** Loads the classes, and the requirements for students who started in a year. Null when there are no classes yet. */
export async function loadCatalogs(since: number | null) {
    const [current, earlier, classes] = await Promise.all([
        getDegreeCatalog(), since && since !== CURRENT_CATALOG ? getDegreeCatalog(since) : null, getScheduleCatalog(),
    ]);
    if (classes === null || classes?.courses.length === 0) {
        return null;
    }
    if (!current || earlier === undefined || !classes) {
        return undefined;
    }
    const {degrees, offered} = updateCodes(earlier ?? current, current, classes);
    const catalogs = withoutInternships(degrees, current, withFullTitles(offered, {...current, courses: {...degrees.courses, ...current.courses}}));
    return {...catalogs, degrees: withPlaceholders(catalogs.degrees)};
}

export type Catalogs = Awaited<ReturnType<typeof loadCatalogs>>;

function loadPicture(code: string) {
    if (hasSystemEmoji(emojiFromCode(code))) return;

    const picture = pictures.get(code) ?? new Image();
    picture.src ||= getTwemojiSvgUrl(code);
    pictures.set(code, picture);
    // The planner works without it.
    return picture.decode().catch(() => undefined);
}

/** Loads what the planner shows first. New students don't wait for the classes, since the first screen doesn't show them. */
export async function prepare(): Promise<Catalogs> {
    const {since, step, term, selected, degree} = loadPlanner();
    const loading = loadCatalogs(since);
    const pictures = Promise.all(EMOJIS[step].map(loadPicture));
    if (step === "start" && degree === null) {
        const moment = pictures.then(() => new Promise<undefined>((resolve) => setTimeout(resolve, MOMENT_MS)));
        return Promise.race([loading, moment]);
    }
    const [catalogs] = await Promise.all([
        loading,
        step === "week" && term && selected.length ? getScheduleSections(term, selected) : null,
        pictures,
    ]);
    return catalogs;
}

/**
 * Loads the files the planner needs. The classes aren't among them: asking for those can start a new copy
 * of the schedule, so that waits until a student goes to the planner.
 */
export async function prepareFiles() {
    const {since} = loadPlanner();
    await Promise.all([getDegreeCatalog(), since && getDegreeCatalog(since), ...EMOJIS.week.map(loadPicture)]);
}
