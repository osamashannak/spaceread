export interface Upload {
    id: string;
    name: string;
    type: string;
    size: number;
    download_count: number;
    created_at: string;
    course_tag: string;
    course_name: string;
    /** "duplicate" means someone else already shared the same file in this course. */
    status: "public" | "in_review" | "duplicate" | "not_published";
}
