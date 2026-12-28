import {CourseItem} from "../typed/searchbox.ts";
import {CourseAPI} from "../typed/course.ts";
import {csrfHeader} from "./csrf.ts";
import {apiFailure, apiSuccess, type ApiResult} from "./errors.ts";

const HOST = import.meta.env.VITE_COURSE_ENDPOINT;
const COURSE_LIST_CACHE_TTL_MS = 5 * 60 * 1000;
let courseListCache: {items: CourseItem[]; expiresAt: number} | undefined;
let pendingCourseList: Promise<CourseItem[] | undefined> | undefined;

export const getCoursesList = async (): Promise<CourseItem[] | undefined> => {
    if (courseListCache && Date.now() < courseListCache.expiresAt) {
        return courseListCache.items;
    }

    if (pendingCourseList) {
        return pendingCourseList;
    }

    const request = (async () => {
        try {
            const response = await fetch(HOST + "/course/list", {
                cache: "no-cache"
            });

            if (!response.ok) {
                return undefined;
            }

            const courses: unknown = await response.json();

            if (!Array.isArray(courses) || !courses.every((course): course is CourseItem =>
                course !== null && typeof course === "object"
                && typeof course.tag === "string" && typeof course.name === "string"
            )) {
                return undefined;
            }

            courseListCache = {
                items: courses,
                expiresAt: Date.now() + COURSE_LIST_CACHE_TTL_MS,
            };

            return courses;
        } catch {
            return undefined;
        }
    })();

    pendingCourseList = request;

    try {
        return await request;
    } finally {
        pendingCourseList = undefined;
    }
}

/** Returns null when there is no such course, and undefined when it couldn't be loaded. */
export const getCourse = async (id: string) => {
    let response;

    try {
        const request = await fetch(HOST + "/course?tag=" + encodeURIComponent(id), {
            cache: "no-cache"
        });
        if (request.status === 404) {
            return null;
        }
        if (!request.ok) {
            return undefined;
        }
        response = await request.json();
    } catch {
        return undefined;
    }

    return response as CourseAPI ?? null;
}

export const uploadFile = async (fileName: string, file: File, courseTag: string): Promise<ApiResult> => {
    const form = new FormData();
    form.set("course_tag", courseTag);
    form.set("file_name", fileName);
    form.set("contents", file);

    let response;

    try {
        response = await fetch(HOST + "/course/upload", {
            method: "POST",
            headers: csrfHeader(),
            body: form,
            credentials: "include"
        });
    } catch {
        return apiFailure(undefined, "courseUpload");
    }

    if (!response.ok) {
        return apiFailure(response, "courseUpload");
    }

    return apiSuccess(undefined);
}

export const reportFile = async (fileId: number, reason: string, details: string): Promise<ApiResult> => {
    let response;

    try {
        response = await fetch(HOST + "/course/report", {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                ...csrfHeader()
            },
            body: JSON.stringify({file_id: String(fileId), reason, details}),
            credentials: "include"
        });
    } catch {
        return apiFailure(undefined, "default");
    }

    return response.ok ? apiSuccess(undefined) : apiFailure(response, "default");
}

export const getDownloadLink = (fileId: number) => {
    return HOST + "/course/download?fileId=" + fileId;
}

export const getPreviewLink = async (fileId: number, signal: AbortSignal): Promise<string> => {
    const response = await fetch(HOST + "/course/preview?fileId=" + fileId, {
        cache: "no-store",
        signal,
    });

    if (!response.ok) {
        throw new Error("Preview is unavailable.");
    }

    const preview: unknown = await response.json();
    if (!preview || typeof preview !== "object" || !("url" in preview) || typeof preview.url !== "string") {
        throw new Error("Preview is unavailable.");
    }

    const url = new URL(preview.url);
    if (url.protocol !== "https:" && url.protocol !== "http:") {
        throw new Error("Preview is unavailable.");
    }

    return url.href;
}

export type CourseWithFiles = CourseItem & { files: number };

// Only extras beside a page, so any failure means none.
const getFileCounts = async (path: string): Promise<CourseWithFiles[]> => {
    try {
        const request = await fetch(HOST + path);
        const response = request.ok ? await request.json() : null;
        return Array.isArray(response) ? response : [];
    } catch {
        return [];
    }
}

// Which of these courses have files.
export const getCoursesWithFiles = (tags: string[]) =>
    getFileCounts("/course/files?tags=" + encodeURIComponent(tags.join(",")));

export const getPopularCourseFiles = () => getFileCounts("/course/files/popular");
