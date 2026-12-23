import type {Degree, DegreeCatalog, DegreeGroup, Minor} from "../../typed/degree.ts";

/** One of the concentrations that a degree splits into. */
export interface Track {
    name: string;
    groups: DegreeGroup[];
}

/** Such as "Concentration 1: History" or "Statistics Concentration: Electives". */
const nameOf = (title: string) => title
    .replace(/^concentration\s+(?:\d+|[ivx]+)\s*:\s*/i, "")
    .replace(/\s+(?:concentration|track|pathway)\b.*$/i, "")
    .replace(/\bMild\/Mod\b/, "Mild/Moderate");

/** The concentrations of a degree, each with its own electives. Empty for most degrees. */
export function tracksOf({groups}: Degree): Track[] {
    const parts = groups.filter(({track}) => track);
    // Some catalogs list them all under one title.
    const all = parts.length === 1 ? parts[0].blocks.map((block): DegreeGroup => ({...parts[0], title: block.title, blocks: [{...block, title: ""}]})) : parts;
    const tracks: Track[] = [];
    for (const group of all) {
        const name = nameOf(group.title);
        // "Urban Planning Electives" belong to "Urban Planning".
        const own = tracks.find((track) => name.startsWith(track.name));
        if (own) {
            own.groups.push(group);
        } else {
            tracks.push({name, groups: [group]});
        }
    }
    return tracks;
}

/** Turns the chosen concentration into a normal part of the degree, and leaves out the others. */
export function withTrack(degree: Degree, name: string | null): Degree {
    const chosen = name && tracksOf(degree).find((track) => track.name === name);
    if (!chosen) {
        return degree;
    }
    return {
        ...degree,
        groups: [
            ...degree.groups.filter(({track}) => !track),
            ...chosen.groups.map(({title, hours, blocks}, i) => ({title: i ? nameOf(title) : name, blocks, ...(hours !== undefined && {hours})})),
        ],
    };
}

const isMinor = ({blocks}: DegreeGroup) => blocks.some(({title, courses}) => title === "Minor" && !courses.length);

/** The minors to choose from. Empty for most degrees, which don't need one. */
export function minorsFor(degree: Degree, {minors = []}: DegreeCatalog): Minor[] {
    if (!degree.groups.some(isMinor)) {
        return [];
    }
    // A minor that is mostly the student's own major doesn't count as one.
    const own = new Set(degree.groups.filter(({title}) => title !== "General Education").flatMap(({blocks}) => blocks.flatMap(({courses}) => courses)));
    return minors.filter(({groups}) => {
        const courses = groups.flatMap(({blocks}) => blocks.flatMap((block) => block.courses));
        return courses.filter((tag) => own.has(tag)).length <= courses.length / 2;
    });
}

/** Puts the courses of the chosen minor in the place that the degree leaves open for one. */
export function withMinor(degree: Degree, catalog: DegreeCatalog, name: string | null): Degree {
    const chosen = name && minorsFor(degree, catalog).find((minor) => minor.name === name);
    if (!chosen) {
        return degree;
    }
    const groups = chosen.groups.map((group): DegreeGroup => ({...group, title: `${name} minor`, blocks: group.blocks.map((block) => ({...block, title: ""}))}));
    return {...degree, groups: degree.groups.flatMap((group) => isMinor(group) ? groups : group)};
}

/** The degree as this student studies it. */
export const studiedDegree = (degree: Degree, catalog: DegreeCatalog, {track, minor}: {track: string | null; minor: string | null}): Degree =>
    withMinor(withTrack(degree, track), catalog, minor);
