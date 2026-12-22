export interface ScheduleMeetingAPI {
    kind: "class" | "final";
    /** 0 is Sunday. */
    days: number[];
    /** Minutes after midnight, or null when the university has not set a time. */
    start: number | null;
    end: number | null;
    start_date: string;
    end_date: string;
    building?: string;
    room?: string;
}

export interface ScheduleRestrictionAPI {
    kind: string;
    /** True when only the listed values can register, false when they cannot. */
    allowed: boolean;
    values: {code?: string; name: string}[];
}

export interface ScheduleInstructorAPI {
    name: string;
    is_primary: boolean;
    professor_email: string | null;
    score: number | null;
    review_count: number;
}

export interface ScheduleSectionAPI {
    crn: string;
    course_tag: string;
    title: string;
    sequence: string;
    campus: string;
    schedule_type: string;
    credit_hours: number;
    /** Zero or negative when the section is full. */
    seats_available: number;
    meetings: ScheduleMeetingAPI[];
    instructors: ScheduleInstructorAPI[];
    linked: boolean;
    /** The choices of sections to take with this one. Null when unknown. */
    links: string[][] | null;
    /** Null when unknown. */
    restrictions: ScheduleRestrictionAPI[] | null;
}

export interface ScheduleCatalogAPI {
    /** Terms that can be planned. The first is the default. */
    terms: {code: string; name: string}[];
    term: string;
    updated_at: string;
    rules: ScheduleRestrictionAPI[][];
    courses: ScheduleCourseAPI[];
}

export interface ScheduleCourseAPI {
    tag: string;
    title: string;
    credit_hours: number;
    /** Such as "(MATH105|MATH115)&PHYS105". "?" is a requirement that isn't a course. */
    prerequisites?: string;
    /** Courses to take in the same semester, unless they were passed before. */
    corequisites?: string[];
    /** The kinds of sections there are. Rules is an index into the catalog's rules. */
    options: {campus: string; open: boolean; rules: number}[];
}
