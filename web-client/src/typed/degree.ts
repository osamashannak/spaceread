/** Course requirements copied from UAEU's catalogs by scripts/sync-degrees.mjs and sync-old-degrees.mjs. */
export interface DegreeCatalog {
    /** Title and credit hours of every course a degree mentions. */
    courses: Record<string, [title: string, creditHours: number]>;
    degrees: Degree[];
    /** Courses of an earlier catalog that nothing current has replaced, as far as we know. */
    retired?: string[];
}

export interface Degree {
    id: string;
    name: string;
    college: string;
    credits: number;
    groups: DegreeGroup[];
    /** Courses in the lists where any one is enough, such as either of two sciences. */
    either?: string[][];
}

export interface DegreeGroup {
    title: string;
    /** Set when fewer hours are needed than the lists add up to. */
    hours?: number;
    /** Only needed by students in this concentration or track. */
    track?: boolean;
    blocks: DegreeBlock[];
}

export interface DegreeBlock {
    title: string;
    hours: number;
    /** Empty for free electives and minors, which aren't listed. */
    courses: string[];
    /** Set when the courses have to be in the same subject, such as one language. */
    oneSubject?: boolean;
}
