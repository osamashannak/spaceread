import type {Upload} from "../typed/upload.ts";
import {csrfHeader} from "./csrf.ts";
import {apiFailure, apiSuccess, type ApiResult} from "./errors.ts";

const UPLOADS = import.meta.env.VITE_COURSE_ENDPOINT + "/course/uploads";

/** The files of whoever is signed in. It fails with status 401 for everyone else. */
export async function getUploads(): Promise<ApiResult<Upload[]>> {
    let response;

    try {
        response = await fetch(UPLOADS, {credentials: "include"});
        if (response.ok) {
            const {uploads} = await response.json() as { uploads: Upload[] };
            return apiSuccess(uploads);
        }
    } catch {
        return apiFailure(undefined, "default");
    }

    return apiFailure(response, "default");
}

export async function deleteUpload(id: string): Promise<ApiResult> {
    let response;

    try {
        response = await fetch(`${UPLOADS}?fileId=${id}`, {
            method: "DELETE",
            headers: csrfHeader(),
            credentials: "include"
        });
    } catch {
        return apiFailure(undefined, "default");
    }

    return response.ok ? apiSuccess(undefined) : apiFailure(response, "default");
}
