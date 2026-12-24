import {getDegreeCatalog, getScheduleCatalog, getScheduleSections} from "../../api/schedule.ts";
import {getTwemojiSvgUrl} from "../../twemoji_config.ts";
import {CURRENT_CATALOG, updateCodes, withoutInternships} from "./catalogs.ts";
import {withPlaceholders} from "./open_courses.ts";
import {loadPlanner} from "./storage.ts";
import {withFullTitles} from "./titles.ts";

// The emojis of the first screen and the buttons above the week.
const EMOJIS = ["1fa84", "1f634", "23f3", "1f6cb", "2b50", "1f3d6", "1f60e"];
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
    const picture = pictures.get(code) ?? new Image();
    picture.src ||= getTwemojiSvgUrl(code);
    pictures.set(code, picture);
    // The planner works without it.
    return picture.decode().catch(() => undefined);
}

/** Loads what the planner shows first. */
export async function prepare(): Promise<Catalogs> {
    const {since, step, term, selected} = loadPlanner();
    const [catalogs] = await Promise.all([
        loadCatalogs(since),
        step === "week" && term && selected.length ? getScheduleSections(term, selected) : null,
        ...EMOJIS.map(loadPicture),
    ]);
    return catalogs;
}
