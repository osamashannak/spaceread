// Titles, descriptions and canonical paths for public pages.
// Shared by the React pages and by scripts/generate-sitemap.mjs, which writes the
// same tags into per-page HTML at deploy time. Node runs this file directly (type
// stripping), so keep it to erasable TypeScript and imports with explicit .ts extensions.
import {encodePathSegment} from "./metadata.ts";

export type PageText = {
    title: string;
    description: string;
    canonicalPath: string;
};

function clean(value: string) {
    return value.replace(/\s+/g, " ").trim();
}

export const PROFESSOR_LOOKUP_TEXT: PageText = {
    title: "Professor Reviews for UAE Universities · SpaceRead",
    description: "Find student reviews and ratings for professors at UAE universities. Choose your university and search by professor name on SpaceRead.",
    canonicalPath: "/professor",
};

export const COURSE_LOOKUP_TEXT: PageText = {
    title: "UAEU Course Materials · SpaceRead",
    description: "Share and find notes, slides, videos, and files for courses at United Arab Emirates University (UAEU).",
    canonicalPath: "/course",
};

export const PLANNER_TEXT: PageText = {
    title: "UAEU Schedule Planner · SpaceRead",
    description: "Pick your courses and get UAEU class schedules that fit together, with professor ratings from students.",
    canonicalPath: "/schedule",
};

export function professorPageText(professor: { name: string; email: string; university: string }): PageText {
    const name = clean(professor.name);
    const university = clean(professor.university);

    return {
        title: `${name} Reviews & Ratings · ${university} · SpaceRead`,
        description: `Read student reviews and ratings for ${name} at ${university} on SpaceRead.`,
        canonicalPath: `/professor/${encodePathSegment(professor.email)}`,
    };
}

export function coursePageText(course: { tag: string; name: string }): PageText {
    const tag = clean(course.tag);
    const name = clean(course.name);

    return {
        title: `${tag}: ${name} · UAEU Course Materials · SpaceRead`,
        description: `Read and share notes, slides, videos, and files for ${tag}: ${name} at United Arab Emirates University (UAEU).`,
        canonicalPath: `/course/${encodePathSegment(course.tag)}`,
    };
}
