
import {AuthUser} from "../typed/user.ts";
import {csrfHeader} from "./csrf.ts";
import {apiFailure, apiSuccess, type ApiResult} from "./errors.ts";

const HOST = import.meta.env.VITE_AUTH_ENDPOINT;

export async function sendLoginRequest(id: string, password: string) {
    let response;

    try {
        response = await fetch(HOST + "/gate/login", {
            method: "POST",
            body: JSON.stringify({id: id, password: password}),
            headers: {
                "Content-Type": "application/json"
            },
            credentials: "include"
        })
    } catch {
        return undefined;
    }

    return response;
}

export async function sendSignUpRequest(id: string, email: string, password: string) {
    let response;

    try {
        response = await fetch(HOST + "/gate/signup", {
            method: "POST",
            body: JSON.stringify({username: id, email, password}),
            headers: {
                "Content-Type": "application/json"
            },
            credentials: "include"
        })
    } catch {
        return undefined;
    }

    return response;
}

export async function sendGoogleLogin(credential: string) {
    let response;

    try {
        response = await fetch(HOST + "/gate/googleLogin", {
            method: "POST",
            body: JSON.stringify({credential}),
            headers: {
                "Content-Type": "application/json"
            },
            credentials: "include"
        })
    } catch {
        return undefined;
    }

    return response;
}

export async function sendGoogleSignup(credential: string, username: string) {
    let response;

    try {
        response = await fetch(HOST + "/gate/googleSignup", {
            method: "POST",
            body: JSON.stringify({credential, username}),
            headers: {
                "Content-Type": "application/json"
            },
            credentials: "include"
        })
    } catch {
        return undefined;
    }

    return response;
}

/** Emails a link to set a new password. It also succeeds for an email that has no account. */
export async function sendPasswordResetEmail(email: string): Promise<ApiResult> {
    let response;

    try {
        response = await fetch(HOST + "/gate/forgotPassword", {
            method: "POST",
            body: JSON.stringify({email}),
            headers: {
                "Content-Type": "application/json"
            },
            credentials: "include"
        })
    } catch {
        return apiFailure(undefined, "passwordReset");
    }

    return response.ok ? apiSuccess(undefined) : apiFailure(response, "passwordReset");
}

/** Signs in with a new password. It fails with status 410 when the link expired or was already used. */
export async function resetPassword(token: string, password: string): Promise<ApiResult<AuthUser & { redirect?: string }>> {
    let response;

    try {
        response = await fetch(HOST + "/gate/resetPassword", {
            method: "POST",
            body: JSON.stringify({token, password}),
            headers: {
                "Content-Type": "application/json"
            },
            credentials: "include"
        })
        if (response.ok) return apiSuccess(await response.json());
    } catch {
        return apiFailure(undefined, "passwordReset");
    }

    return apiFailure(response, "passwordReset");
}

export async function getAccountSettings() {
    let response;

    try {
        response = await fetch(HOST + "/gate/account/settings", {
            credentials: "include"
        })
    } catch {
        return undefined;
    }

    if (!response || !response.ok) return undefined;
    return await response.json() as AuthUser;
}

export async function logout() {
    let response;

    try {
        response = await fetch(HOST + "/gate/logout", {
            method: "POST",
            headers: csrfHeader(),
            credentials: "include"
        })
    } catch {
        return undefined;
    }

    return response;
}