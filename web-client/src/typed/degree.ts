/** Course requirements copied from UAEU's catalogs by scripts/sync-degrees.mjs and sync-old-degrees.mjs. */
export interface DegreeCatalog {
    /** Title and credit hours of every course a degree mentions. */
    courses: Record<string, [title: string, creditHours: number]>;
    degrees: Degree[];
    /** Only in the catalogs with a degree that needs one. */
    minors?: Minor[];
    /** Courses of an earlier catalog that nothing current has replaced, as far as we know. */
    retired?: string[];
}

export interface Minor {
    id: string;
    name: string;
    credits: number;
    groups: DegreeGroup[];
}

export interface Degree extends Minor {
    college: string;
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
