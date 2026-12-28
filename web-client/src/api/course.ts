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

const postUpload = (step: "start" | "finish", body: object) => fetch(`${HOST}/course/uploads/${step}`, {
    method: "POST",
    headers: {
        "Content-Type": "application/json",
        ...csrfHeader()
    },
    body: JSON.stringify(body),
    credentials: "include"
});

// Only XMLHttpRequest tells how much was sent. The status is 0 when the connection was lost.
const sendToStorage = (url: string, file: File, onProgress: (percent: number) => void) => new Promise<number>((resolve) => {
    const request = new XMLHttpRequest();
    request.open("PUT", url);
    request.setRequestHeader("Content-Type", "application/octet-stream");
    request.setRequestHeader("x-ms-blob-type", "BlockBlob");
    request.upload.onprogress = event => onProgress(Math.floor(event.loaded / event.total * 100));
    request.onloadend = () => resolve(request.status);
    request.send(file);
});

// The file has already been sent, so a short loss of connection shouldn't waste that. Asking again is safe.
const finishUpload = async (id: string) => {
    for (let attempt = 1; ; attempt++) {
        try {
            return await postUpload("finish", {id});
        } catch (error) {
            if (attempt === 4) throw error;
            await new Promise(resolve => setTimeout(resolve, attempt * 2000));
        }
    }
};

/**
 * Sends a file straight to storage through a link from the server, which then checks what arrived. The server
 * itself can't receive files over 32 MB.
 */
export const uploadFile = async (title: string, file: File, courseTag: string, onProgress: (percent: number) => void): Promise<ApiResult> => {
    try {
        const started = await postUpload("start", {course_tag: courseTag, file_name: file.name, title, size: file.size});
        if (!started.ok) {
            return apiFailure(started, "courseUpload");
        }

        const {id, url} = await started.json() as { id: string; url: string };
        const status = await sendToStorage(url, file, onProgress);
        if (status === 0) {
            return {ok: false, message: "The upload was interrupted. Check your connection and try again."};
        }
        if (status !== 201) {
            return {ok: false, status, message: "Upload failed. Please try again."};
        }

        const finished = await finishUpload(id);
        return finished.ok ? apiSuccess(undefined) : apiFailure(finished, "courseUpload");
    } catch {
        return apiFailure(undefined, "courseUpload");
    }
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
