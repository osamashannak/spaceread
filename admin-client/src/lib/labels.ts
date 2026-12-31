import type {AdminCourseFileScanStatus, AdminCourseFileSummary, AdminReview} from "@/lib/admin_api";

export type Tone = "default" | "success" | "warning" | "danger" | "info" | "outline";
export type Status = { label: string; tone: Tone };

type ReviewState = Pick<AdminReview, "visible" | "reviewed" | "deleted_at"> & Partial<Pick<AdminReview, "unchecked">>;

/** A review the filter hid when it was posted, that no admin has looked at. */
export function isHeld(review: ReviewState) {
    return !review.visible && !review.reviewed && !review.deleted_at;
}

/** A public review that the filter could not check when it was posted, and no admin has looked at. */
export function isUnchecked(review: ReviewState) {
    return review.visible && Boolean(review.unchecked) && !review.reviewed && !review.deleted_at;
}

export function reviewStatus(review: ReviewState): Status {
    if (review.deleted_at) return {label: "Deleted by the student", tone: "default"};
    if (isUnchecked(review)) return {label: "Public, not checked", tone: "warning"};
    if (review.visible) return {label: "Public", tone: "success"};
    return isHeld(review) ? {label: "Held by the filter", tone: "warning"} : {label: "Hidden", tone: "danger"};
}

export const scanLabels: Record<AdminCourseFileScanStatus, Status> = {
    clean: {label: "Scan passed", tone: "success"},
    pending: {label: "Waiting for scan", tone: "default"},
    suspicious: {label: "Suspicious", tone: "warning"},
    malicious: {label: "Malware found", tone: "danger"},
    error: {label: "Scan failed", tone: "warning"},
};

export function fileStatus(file: Pick<AdminCourseFileSummary, "visible" | "reviewed" | "deleted_at" | "erased_at">): Status {
    if (file.erased_at) return {label: "Erased", tone: "default"};
    if (file.deleted_at) return {label: "Deleted by the student", tone: "default"};
    if (file.visible) return {label: "Public", tone: "success"};
    return file.reviewed ? {label: "Rejected", tone: "danger"} : {label: "Not reviewed", tone: "info"};
}

// The categories offered by the public site's report windows for reviews and replies, and the reason that fits each.
const reportCategories: Record<string, string> = {
    "Personal attack or character insult": "personal_attack",
    "Profanity, slurs, or abusive language": "profanity_slur",
    "Accusation of illegal conduct": "illegal_accusation",
    "Allegation of bias or favoritism": "bias_favoritism",
    "Fake-review manipulation claim": "fake_review",
    "Threat or intent to harm": "threat_harm",
    "Privacy concern": "personal_or_sensitive_info",
    "Spam, gibberish, duplicate, or not a genuine review": "spam",
    "Question rather than a review": "irrelevant_or_low_quality",
    "Trying to identify or pressure someone": "personal_or_sensitive_info",
    "Spam or off-topic": "spam",
};

/** Splits "Privacy concern: my phone number" into what was chosen and what was typed. */
export function parseReport(reason: string) {
    const category = Object.keys(reportCategories).find(label => reason === label || reason.startsWith(`${label}: `));
    if (!category) return {category: reason, details: "", reasonCode: undefined};
    return {category, details: reason.slice(category.length + 2), reasonCode: reportCategories[category]};
}

const targetNames: Record<string, [string, string]> = {
    professor_review: ["review", "reviews"],
    review_reply: ["reply", "replies"],
    review_attachment: ["photo", "photos"],
    review_rating: ["vote", "votes"],
    review_report: ["report", "reports"],
    course_file: ["file", "files"],
    professor_request: ["professor request", "professor requests"],
    professor: ["professor", "professors"],
    course: ["course", "courses"],
    account: ["account", "accounts"],
};

const actionTexts: Record<string, (what: string) => string> = {
    approve: what => `Kept ${what} public`,
    reject: what => `Rejected ${what}`,
    hide: what => `Hid ${what}`,
    restore: what => `Made ${what} public`,
    dismiss: what => `Declined ${what}`,
    resolve: what => `Closed ${what}`,
    note: what => `Added a note to ${what}`,
    delete: what => `Deleted ${what}`,
    edit: what => `Edited ${what}`,
    merge: what => `Merged ${what}`,
    "account delete": what => `Erased ${what}`,
    "course_file delete": what => `Erased ${what}`,
    "course_file approve": what => `Approved ${what}`,
    "course_file mark_duplicate": what => `Hid ${what} as a duplicate`,
    "professor_request approve": what => `Added the professor from ${what}`,
    "professor_request reject": what => `Declined ${what}`,
    "professor_request mark_duplicate": what => `Marked ${what} as already listed`,
};

/** "Hid this review", or "Hid 12 reviews" when a total is given. */
export function describeAction({action, target_type: type, note}: { action: string; target_type: string; note?: string }, total?: number) {
    const [one, many] = targetNames[type] ?? [type, type];
    const what = total === undefined ? `this ${one}` : total === 1 ? `${one === "account" ? "an" : "a"} ${one}` : `${total.toLocaleString("en-US")} ${many}`;
    if (isUndo({action, note})) return `Undid the decision on ${what}`;
    const text = actionTexts[`${type} ${action}`] ?? actionTexts[action];
    return text ? text(what) : `${action}: ${what}`;
}

/** The server logs an undone decision as an edit with this note. */
export function isUndo({action, note}: { action: string; note?: string }) {
    return action === "edit" && note === "Decision undone.";
}

/** Which details panel shows a logged target, when there is one. */
export const targetPanels: Record<string, "review" | "reply" | "file" | "professor" | undefined> = {
    professor_review: "review",
    review_rating: "review",
    review_reply: "reply",
    course_file: "file",
    professor: "professor",
};
