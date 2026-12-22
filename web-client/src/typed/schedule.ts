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
