import {plural} from "./format.ts";
import {groupChoices, isReadyFor, wholeArea, type NeedSection, type OfferedCourse} from "./needs.ts";
import {USUAL_HOURS} from "./open_courses.ts";

/** One line of the course list: a course, or a choice that opens. */
export interface Entry {
    /** What the choice is for. Without one, it's named after its courses. */
    title?: string;
    /** How many to choose, such as "Choose 2". */
    label: string;
    /** Whether more than one can be picked. */
    several: boolean;
    courses: OfferedCourse[];
}

export interface CourseList {
    title: string;
    /** What the student can take now, also when it's full. */
    now: Entry[];
    /** What has to wait. */
    later: Entry[];
    /** How many of the choices are needed, when it's not all of them. */
    pick: string | null;
    notOffered: string[];
    /** Courses of an earlier catalog that aren't taught anymore. */
    retired: string[];
}

const LISTS: {title: string; kinds: NeedSection["kind"][]}[] = [
    {title: "Your major", kinds: ["required", "choice", "track", "free"]},
    {title: "General education", kinds: ["general"]},
];

/** "2" is simpler than "6 credits", when every course is the same size. */
export function amount(hours: number, courses: OfferedCourse[]): string {
    const size = courses[0]?.creditHours;
    return size && hours % size === 0 && courses.every(({creditHours}) => creditHours === size) ? String(hours / size) : plural(hours, "credit");
}

/** Puts everything a student needs in two plain lists, where nothing opens more than once. */
export function courseLists(needs: NeedSection[], selected: string[]): CourseList[] {
    return LISTS.map(({title, kinds}) => {
        const sections = needs.filter(({kind}) => kinds.includes(kind));
        const now: Entry[] = [];
        const later: Entry[] = [];
        const add = (entry: Entry) => entry.courses.length && (entry.courses.some(isReadyFor) ? now : later).push(entry);

        for (const section of sections) {
            if (section.kind === "required" || section.kind === "general") {
                const ready = coursesOf(section.courses.filter(isReadyFor), section, needs, selected);
                const shown = new Set(ready.flatMap(({courses}) => courses.map(({tag}) => tag)));
                now.push(...ready);
                later.push(...coursesOf(section.courses.filter(({tag}) => !shown.has(tag)), section));
            } else if (section.kind === "choice") {
                const one = groupChoices(section.courses).length === 1;
                add({title: section.title, label: one ? "Choose one" : `Choose ${amount(section.hoursLeft, section.courses)}`, several: !one, courses: section.courses});
            }
        }
        // Students only have one of these, so they don't each need a line.
        const tracks = sections.filter(({kind}) => kind === "track");
        add({title: "Concentrations", label: "Open yours", several: true, courses: tracks.flatMap((section) => section.courses.map((course) => ({...course, list: section.title})))});

        const free = sections.find(({kind, courses}) => kind === "free" && courses.length);
        if (free) {
            const number = Math.ceil(free.hoursLeft / USUAL_HOURS);
            add({title: free.title, label: `Choose ${number === 1 ? "one" : number}`, several: number > 1, courses: free.courses});
        }

        const areas = sections.find(({kind, all}) => kind === "general" && !all);
        const needed = areas && amount(areas.hoursLeft, areas.courses);
        return {
            title, now, later,
            pick: areas && needed !== String(now.filter(({courses}) => courses[0].listHours).length) ? needed! : null,
            notOffered: sections.flatMap(({notOffered}) => notOffered),
            retired: sections.flatMap(({retired}) => retired),
        };
    }).filter(({now, later, notOffered, retired}) => now.length + later.length + notOffered.length + retired.length);
}

/** A line for each course, and one for each area that several courses count for. */
function coursesOf(courses: OfferedCourse[], section: NeedSection, needs: NeedSection[] = [], selected: string[] = []): Entry[] {
    const areas = new Map<string, Entry>();
    return groupChoices(courses).flatMap((group): Entry[] => {
        const [first] = group;
        const inArea = needs.length ? wholeArea(group, needs, selected) : group;
        const area = first.list && areas.get(first.list);
        if (area) {
            // More than one is needed, such as two courses in the same language.
            area.courses.push(...inArea.filter(({tag}) => !area.courses.some((course) => course.tag === tag)));
            area.several = true;
            area.label = `Choose ${amount(first.listHours ?? 0, area.courses)}`;
            return [];
        }
        const several = Boolean(first.list) && !first.either.length;
        const all = several && needs.length ? section.courses.filter(({list}) => list === first.list) : inArea;
        const entry = {title: first.list, label: several ? `Choose ${amount(first.listHours ?? 0, all)}` : "Choose one", several, courses: [...all]};
        if (first.list) {
            areas.set(first.list, entry);
        }
        return [entry];
    });
}
