import {dispatchAdminAuthLost} from "@/lib/admin_auth";

const adminEndpoint = stripTrailingSlash(import.meta.env.VITE_ADMIN_ENDPOINT || "/api/admin");
const csrfCookieName = import.meta.env.VITE_CSRF_COOKIE_NAME || "sr_c";

export class AdminApiError extends Error {
    status: number;
    code?: string;

    constructor(message: string, status: number, code?: string) {
        super(message);
        this.name = "AdminApiError";
        this.status = status;
        this.code = code;
    }
}

export type AdminReason = {
    code: string;
    label: string;
    policy_area: string;
    policy_reference?: string;
    active: boolean;
    sort_order: number;
};

export type AdminReviewListResponse = {
    reviews: AdminReview[];
    limit: number;
    offset: number;
    total: number;
};

export type AdminSuspiciousReviewPairListResponse = {
    pairs: AdminSuspiciousReviewPair[];
    limit: number;
    offset: number;
};

export type AdminSuspiciousReviewRatingPairListResponse = {
    pairs: AdminSuspiciousReviewRatingPair[];
    limit: number;
    offset: number;
};

export type AdminDeleteReviewRatingsResponse = {
    success: boolean;
    requested_count: number;
    deleted_count: number;
    affected_review_ids: string[];
};

export type AdminCourseFileListResponse = {
    files: AdminCourseFileSummary[];
    limit: number;
    offset: number;
};

export type AdminProfessorRequestStatus = "pending" | "approved" | "rejected" | "dismissed";

export type AdminProfessorRequestStatusFilter = AdminProfessorRequestStatus | "all";

export type AdminProfessorRequestStatusCounts = Record<AdminProfessorRequestStatusFilter, number>;

export type AdminProfessorRequestDuplicateFilter = "all" | "likely" | "not_likely";

export type AdminProfessorRequestDuplicateCounts = Record<AdminProfessorRequestDuplicateFilter, number>;

export type AdminProfessorRequestListResponse = {
    requests: AdminProfessorRequest[];
    limit: number;
    offset: number;
    total: number;
    group_total: number;
    status_counts: AdminProfessorRequestStatusCounts;
    status_group_counts?: AdminProfessorRequestStatusCounts;
    duplicate_counts: AdminProfessorRequestDuplicateCounts;
    duplicate_group_counts?: AdminProfessorRequestDuplicateCounts;
};

export type AdminProfessorRequestDecision = "approve" | "reject" | "mark_duplicate";

export type AdminProfessorRequestDecisionBody = {
    decision: AdminProfessorRequestDecision;
    professor_name?: string;
    professor_email?: string;
    university?: string;
    college?: string;
    resolved_professor_email?: string;
    reason_code?: string;
    note?: string;
};

export type AdminProfessorRequestDecisionResponse = {
    success: boolean;
    request: AdminProfessorRequest;
    action: string;
};

export type AdminProfessorRequestGroupDecisionResponse = AdminProfessorRequestDecisionResponse & {
    affected_count: number;
};

export type AdminReviewFilters = {
    sort: "newest" | "oldest" | "most_reports" | "new_reports";
    needs_attention: boolean;
    deleted?: "exclude" | "only";
    visible?: "any" | "visible" | "hidden";
    /** Adds the reviews published while the safety check was failing to the visible or hidden ones. */
    include_unchecked?: boolean;
    reviewed?: "any" | "reviewed" | "not_reviewed";
    media?: "any" | "with_media";
    open_reports?: "any" | "has";
    student_verified?: "any" | "verified";
    search?: string;
    language?: string;
    score_min?: string;
    score_max?: string;
    created_from?: string;
    created_to?: string;
};

export type AdminCourseFileFilters = {
    sort: "newest" | "oldest" | "largest" | "most_downloads";
    needs_attention: boolean;
    visible?: "any" | "visible" | "hidden";
    reviewed?: "any" | "reviewed" | "not_reviewed";
    /** "blocked" is anything the scan stopped that still needs attention. */
    scan_status?: "any" | "blocked" | AdminCourseFileScanStatus;
    search?: string;
};

export type AdminSuspiciousReviewFilters = {
    min_score: string;
    similarity_threshold: string;
    visible: "at_least_one" | "both" | "include_hidden";
    search: string;
    professor_email: string;
};

export type AdminSuspiciousReviewRatingFilters = {
    min_score: string;
    value: "any" | "like" | "dislike" | "mixed";
    visible: "visible" | "hidden" | "any";
    search: string;
    review_id: string;
    professor_email: string;
};

export type AdminReasonsResponse = {
    reasons: AdminReason[];
};

export type AdminReasonResponse = {
    reason: AdminReason;
};

export type AdminSessionResponse = {
    user: {
        id: string;
        username?: string;
        email?: string;
        role: string;
    };
};

export type AdminDecisionResponse = {
    success: boolean;
    review: AdminReview;
    resolved_report_count: number;
    action: string;
};

export type AdminReviewPairDecision = {
    review_1: AdminReview;
    review_2: AdminReview;
    action: string;
};

export type AdminBulkPairDecisionResponse = {
    success: boolean;
    pairs: AdminReviewPairDecision[];
    resolved_report_count: number;
    action: string;
};

export type AdminReplyDecisionResponse = {
    success: boolean;
    review: AdminReview;
    reply: AdminReviewReply;
    action: string;
    resolved_report_count?: number;
};

export type AdminCourseFileDecisionResponse = {
    success: boolean;
    file: AdminCourseFileSummary;
    action: string;
};

/** Where something was sent from. Older things only have the address and browser of the visitor's first visit. */
export type AdminSender = {
    ip_address?: string;
    ip_from?: "submission" | "first_visit";
    /** False when the address was saved while the sender could still choose it. */
    ip_checked: boolean;
    user_agent?: string;
    user_agent_from?: "submission" | "first_visit";
};

export type AdminReview = AdminSender & {
    sort_index: string;
    id: string;
    professor_email: string;
    professor_name: string;
    professor_college?: string;
    professor_university?: string;
    score: number;
    positive: boolean;
    text: string;
    created_at: string;
    language: string;
    like_count: number;
    dislike_count: number;
    reply_count: number;
    grade_received?: string;
    course_taken?: string;
    attachment?: AdminReviewAttachment;
    gif?: string;
    visible: boolean;
    reviewed: boolean;
    /** Published while the safety check was failing. */
    unchecked: boolean;
    reviewed_at?: string;
    reviewer_user_id?: string;
    deleted_at?: string;
    uaeu_origin: boolean;
    student_verified: boolean;
    session_id?: string;
    user_id?: string;
    browser_fingerprint?: AdminClientFingerprint;
    thumbmark_fingerprint?: string;
    creep_fingerprint?: string;
    moderation_reason_code?: string;
    moderation_note?: string;
    pinned: boolean;
    reports: AdminReviewReport[];
    replies: AdminReviewReply[];
    ratings: AdminReviewRating[];
    action_history: AdminModerationAction[];
};

export type AdminSuspiciousReviewPair = {
    review_1: AdminReview;
    review_2: AdminReview;
    suspicion_score: number;
    content_similarity: number;
    created_delta_seconds: number;
    same_ip: boolean;
    same_uaeu_ip: boolean;
    same_session: boolean;
    same_user: boolean;
    same_user_agent: boolean;
    same_thumbmark: boolean;
    same_creep: boolean;
    similar_content: boolean;
    same_language: boolean;
    same_score: boolean;
    same_recommendation: boolean;
    close_timing: boolean;
};

export type AdminSuspiciousReviewRatingReview = {
    id: string;
    professor_email: string;
    professor_name: string;
    text: string;
    score: number;
    positive: boolean;
    created_at: string;
    visible: boolean;
    like_count: number;
    dislike_count: number;
};

export type AdminSuspiciousReviewRatingPair = {
    review: AdminSuspiciousReviewRatingReview;
    rating_1: AdminReviewRating;
    rating_2: AdminReviewRating;
    suspicion_score: number;
    created_delta_seconds: number;
    same_ip: boolean;
    same_user_agent: boolean;
    same_thumbmark: boolean;
    same_creep: boolean;
    same_value: boolean;
    close_timing: boolean;
};

export type AdminClientFingerprint = {
    version?: string;
    generated_at?: string;
    components?: AdminClientFingerprintComponent[];
};

export type AdminClientFingerprintComponent = {
    source: string;
    fingerprint: string;
    version?: string;
    duration_ms?: number;
    signals?: Record<string, unknown>;
    error?: string;
};

export type AdminReviewAttachment = AdminSender & {
    id: string;
    mime_type: string;
    size: number;
    width: number;
    height: number;
    visible: boolean;
    reviewed: boolean;
    reviewed_at?: string;
    reviewer_user_id?: string;
    moderation_reason_code?: string;
    moderation_note?: string;
    created_at: string;
    url: string;
    blob_name: string;
};

export type AdminReviewReport = AdminSender & {
    id: string;
    review_id: string;
    reason: string;
    session_id: string;
    user_id?: string;
    created_at: string;
    resolved: boolean;
    resolved_at?: string;
    resolver_user_id?: string;
    resolution_action?: string;
    resolution_reason_code?: string;
    resolution_note?: string;
};

/** A report on a reply. Any decision on the reply closes it. */
export type AdminReplyReport = AdminSender & {
    id: string;
    reply_id: string;
    reason: string;
    session_id?: string;
    user_id?: string;
    created_at: string;
    resolved: boolean;
    resolved_at?: string;
};

export type AdminReviewReply = AdminSender & {
    id: string;
    review_id: string;
    text: string;
    gif?: string;
    visible: boolean;
    reviewed: boolean;
    reviewed_at?: string;
    reviewer_user_id?: string;
    moderation_reason_code?: string;
    moderation_note?: string;
    deleted_at?: string;
    created_at: string;
    author?: string;
    mention?: string;
    op: boolean;
    like_count: number;
    session_id: string;
    user_id?: string;
    open_report_count?: number;
};

export type AdminReviewRating = AdminSender & {
    review_id: string;
    value: "like" | "dislike";
    session_id: string;
    user_id?: string;
    thumbmark_fingerprint?: string;
    creep_fingerprint?: string;
    created_at: string;
};

export type AdminModerationAction = {
    id: string;
    actor_user_id?: string;
    target_type: string;
    target_id: string;
    action: string;
    reason_code?: string;
    note?: string;
    previous_state?: unknown;
    next_state?: unknown;
    created_at: string;
};

export type AdminReviewReplyResponse = {
    reply: AdminReviewReply;
    parent_review: AdminReview;
    reports?: AdminReplyReport[];
    likes: AdminReplyLike[];
    action_history: AdminModerationAction[];
};

export type AdminReplyLike = {
    reply_id: string;
    session_id: string;
    user_id?: string;
    ip_address?: string;
    created_at: string;
};

export type AdminEntitySession = {
    id: string;
    user_id?: string;
    user_agent?: string;
    ip_address: string;
    ip_checked: boolean;
    created_at?: string;
};

export type AdminUserAccount = {
    id: string;
    username: string;
    email: string;
    role: string;
    status: string;
    created_at: string;
    last_login_at?: string;
};

export type AdminUserIdentity = {
    id: string;
    provider: string;
    email: string;
    email_verified: boolean;
    created_at: string;
};

export type AdminLoginSession = {
    id: string;
    user_id: string;
    session_id: string;
    created_at: string;
    last_seen_at?: string;
    expires_at: string;
    revoked_at?: string;
    user_agent?: string;
    ip_address?: string;
};

export type AdminEntityStats = {
    hidden_content_count: number;
    open_report_count: number;
    recent_activity_count: number;
    distinct_session_count?: number;
    distinct_user_count?: number;
    first_seen?: string;
    last_seen?: string;
};

export type AdminEntityActivity = {
    reviews: AdminReviewSummary[];
    replies: AdminReviewReplySummary[];
    reports: AdminReviewReportSummary[];
    ratings: AdminReviewRatingSummary[];
    reply_likes: AdminReplyLike[];
    professor_requests: AdminProfessorRequestSummary[];
    course_files: AdminCourseFileSummary[];
    attachments: AdminReviewAttachmentSummary[];
    actions: AdminModerationAction[];
};

export type AdminReviewSummary = {
    id: string;
    professor_email: string;
    professor_name: string;
    score: number;
    positive: boolean;
    text: string;
    created_at: string;
    visible: boolean;
    reviewed: boolean;
    deleted_at?: string;
    like_count: number;
    dislike_count: number;
    reply_count: number;
    session_id?: string;
    user_id?: string;
    ip_address?: string;
    open_report_count: number;
    media_kind?: "attachment" | "gif";
};

export type AdminReviewReplySummary = {
    id: string;
    review_id: string;
    professor_email: string;
    professor_name: string;
    text: string;
    created_at: string;
    visible: boolean;
    reviewed: boolean;
    deleted_at?: string;
    author?: string;
    mention?: string;
    op: boolean;
    like_count: number;
    session_id: string;
    user_id?: string;
    ip_address?: string;
    gif?: string;
    /** The start of the review this replies to. */
    review_text: string;
    open_report_count?: number;
};

export type AdminReviewReportSummary = {
    id: string;
    review_id: string;
    /** Set when the report is on a reply to the review. */
    reply_id?: string;
    reason: string;
    session_id?: string;
    user_id?: string;
    created_at: string;
    resolved: boolean;
    resolved_at?: string;
    review_text: string;
    professor_name: string;
};

export type AdminReviewRatingSummary = {
    review_id: string;
    professor_name: string;
    value: "like" | "dislike";
    session_id: string;
    user_id?: string;
    ip_address: string;
    created_at: string;
};

export type AdminReviewAttachmentSummary = AdminSender & {
    id: string;
    review_id?: string;
    mime_type: string;
    size: number;
    width: number;
    height: number;
    visible: boolean;
    reviewed: boolean;
    blob_name: string;
    created_at: string;
    url: string;
    professor_name?: string;
    review_text?: string;
    review_deleted: boolean;
    review_hidden: boolean;
};

export type AdminProfessorRequestSummary = AdminSender & {
    id: string;
    professor_name: string;
    professor_email?: string;
    university: string;
    college?: string;
    status: string;
    session_id: string;
    user_id?: string;
    created_at: string;
    reviewed_at?: string;
    reviewer_user_id?: string;
    moderation_reason_code?: string;
    moderation_note?: string;
    resolved_professor_email?: string;
};

export type AdminProfessorRequest = AdminProfessorRequestSummary & {
    related_group_id: string;
    related_request_count: number;
    related_pending_request_count?: number;
    likely_duplicate: boolean;
    matches: AdminProfessorMatch[];
    /** Missing until the daily check has seen the request. */
    check?: AdminProfessorRequestCheck;
    action_history: AdminModerationAction[];
};

/** What the university's own staff list says. The details are empty when the professor wasn't found. */
export type AdminProfessorRequestCheck = {
    note: string;
    name: string;
    email: string;
    university: string;
    college: string;
    url: string;
};

export type AdminProfessorMatch = {
    email: string;
    name: string;
    university: string;
    college: string;
    visible: boolean;
    match_type: string;
    name_similarity: number;
};

export type AdminCourseFileScanStatus = "pending" | "clean" | "suspicious" | "malicious" | "error";

export type AdminCourseFileScan = {
    status: AdminCourseFileScanStatus;
    scanned_at?: string;
    findings: { code: string; message: string; severity: "suspicious" | "malicious" }[];
    error?: string;
    sha256?: string;
    duplicate_count: number;
    /** Identical uploads in the same course that are public or waiting for review. */
    copy_count: number;
    public_copy_count: number;
    /** Missing until the preview job has handled the file. */
    preview?: AdminCourseFilePreview;
    /** Missing, or version 0, until every page has been checked. */
    check?: AdminCourseFileCheck;
};

export type AdminCourseFileCheck = {
    version: number;
    pages: number;
    warnings: { page?: number; category: string; score: number }[] | null;
    more_warnings?: number;
};

export type AdminCourseFilePreview = {
    status: "ready" | "failed";
    /** A PDF copy is available from getAdminCourseFilePreview. */
    converted: boolean;
    hidden: { kind: string; page?: number; text?: string }[];
    more_hidden?: number;
};

export type AdminCourseFileReport = AdminSender & {
    session_id: string;
    reason: string;
    details?: string;
    created_at: string;
};

export type AdminCourseFileSummary = AdminSender & {
    id: string;
    name: string;
    type: string;
    size: number;
    visible: boolean;
    reviewed: boolean;
    course_tag: string;
    course_name: string;
    download_count: number;
    created_at: string;
    user_id?: string;
    session_id?: string;
    reviewed_at?: string;
    reviewer_user_id?: string;
    moderation_reason_code?: string;
    moderation_note?: string;
    deleted_at?: string;
    /** Set once only the record of a rejected file is left. */
    erased_at?: string;
    blob_name: string;
    url?: string;
    scan: AdminCourseFileScan;
    open_reports?: AdminCourseFileReport[];
    action_history?: AdminModerationAction[];
};

export type AdminSessionDetailResponse = {
    session: AdminEntitySession;
    stats: AdminEntityStats;
    activity: AdminEntityActivity;
    login_sessions: AdminLoginSession[];
};

export type AdminUserDetailResponse = {
    user: AdminUserAccount;
    identities: AdminUserIdentity[];
    sessions: AdminEntitySession[];
    login_sessions: AdminLoginSession[];
    stats: AdminEntityStats;
    activity: AdminEntityActivity;
};

export type AdminIPDetailResponse = {
    ip_address: string;
    stats: AdminEntityStats;
    sessions: AdminEntitySession[];
    login_sessions: AdminLoginSession[];
    activity: AdminEntityActivity;
};

export type AdminStatsRangeKey = "7d" | "30d" | "90d" | "12m" | "all";

export type AdminStatsBucket = "day" | "week" | "month";

export type AdminStatsCounts = {
    reviews: number;
    verified_reviews: number;
    positive_reviews: number;
    hidden_reviews: number;
    deleted_reviews: number;
    review_score_sum: number;
    replies: number;
    ratings: number;
    helpful_ratings: number;
    course_files: number;
    professor_requests: number;
    signups: number;
    sessions: number;
    reports: number;
    reports_resolved: number;
    moderation_actions: number;
    active_contributors: number;
    professor_views: number;
    course_views: number;
    file_downloads: number;
};

export type AdminStatsPoint = AdminStatsCounts & {
    start: string;
};

export type AdminStatsCount = {
    key: string;
    count: number;
};

export type AdminStatsResponse = {
    range: {
        key: AdminStatsRangeKey;
        bucket: AdminStatsBucket;
        from: string;
        to: string;
        timezone: string;
    };
    series: AdminStatsPoint[];
    current: AdminStatsCounts;
    previous?: AdminStatsCounts;
    totals: {
        reviews: number;
        professors: number;
        courses: number;
        course_files: number;
        ratings: number;
        users: number;
        professor_views: number;
        course_views: number;
        file_downloads: number;
    };
    backlog: {
        unreviewed_reviews: number;
        unreviewed_recent_reviews: number;
        unreviewed_replies: number;
        unreviewed_course_files: number;
        open_reports: number;
        pending_professor_requests: number;
    };
    turnaround: {
        reviews_hours: number | null;
        course_files_hours: number | null;
        reports_hours: number | null;
        professor_requests_hours: number | null;
    };
    moderation_actions: AdminStatsCount[];
    reviews_by_university: AdminStatsCount[];
    top_professors: {
        email: string;
        name: string;
        university: string;
        reviews: number;
    }[];
};

export async function getAdminStats(
    signal?: AbortSignal,
    options: { range?: AdminStatsRangeKey; bucket?: AdminStatsBucket } = {},
) {
    const params = new URLSearchParams({range: options.range || "30d"});
    if (options.bucket) params.set("bucket", options.bucket);
    return adminFetch<AdminStatsResponse>(`/stats?${params.toString()}`, {signal});
}

export type AdminCatalogProfessor = {
    email: string;
    name: string;
    college: string;
    university: string;
    visible: boolean;
    aliases: string[];
    views: number;
    review_count: number;
    visible_review_count: number;
    course_count: number;
    moderated_at?: string;
};

export type AdminCatalogProfessorDetail = AdminCatalogProfessor & {
    courses: { tag: string; name: string }[];
    views_last_30_days: number;
    action_history: AdminModerationAction[];
};

export type AdminCatalogProfessorListResponse = {
    professors: AdminCatalogProfessor[];
    total: number;
    limit: number;
    offset: number;
    universities: string[];
};

export type AdminCatalogProfessorQuery = {
    search?: string;
    visible?: "any" | "visible" | "hidden";
    university?: string;
    sort?: "reviews" | "views" | "name" | "fewest_reviews";
    offset?: number;
};

export type AdminCatalogProfessorUpdate = {
    name: string;
    college: string;
    university: string;
    aliases: string[];
    visible: boolean;
    course_tags: string[];
    reason_code?: string;
    note?: string;
};

export type AdminCatalogCourse = {
    tag: string;
    name: string;
    views: number;
    file_count: number;
    visible_file_count: number;
    professor_count: number;
};

export type AdminCatalogCourseListResponse = {
    courses: AdminCatalogCourse[];
    total: number;
    limit: number;
    offset: number;
};

/** Decisions that can be made now. */
export type AdminQueueCounts = {
    reported_reviews: number;
    reported_replies: number;
    held_reviews: number;
    course_files: number;
    professor_requests: number;
};

export type AdminOverviewActivity = {
    reviews: number;
    replies: number;
    reports: number;
    course_files: number;
    professor_requests: number;
};

export type AdminOverview = {
    queues: AdminQueueCounts;
    oldest: Partial<Record<keyof AdminQueueCounts, string>>;
    last_week: AdminOverviewActivity;
    week_prior: AdminOverviewActivity;
    files: {
        waiting_for_scan: number;
        last_scan_at?: string;
        blocked: number;
        public_blocked: number;
        failed_previews: number;
    };
    schedules: { term: string; synced_at: string }[];
};

export type AdminActivityType = "all" | "reviews" | "replies" | "photos" | "ratings" | "files" | "requests" | "catalog";

export type AdminActivityEntry = {
    id: string;
    created_at: string;
    actor?: string;
    target_type: string;
    action: string;
    reason_code?: string;
    reason_label?: string;
    note?: string;
    /** How many things this one decision changed. Only the first few are in targets. */
    count: number;
    report_count: number;
    targets: { id: string; title: string; text?: string }[];
};

export type AdminSearchResult = {
    kind: "professor" | "course" | "course_file" | "professor_request" | "review" | "reply" | "session" | "user" | "ip";
    id: string;
    title: string;
    subtitle: string;
    hidden: boolean;
};

function queryString(values: Record<string, string | number | boolean | undefined>) {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(values)) {
        if (value !== undefined && value !== "" && value !== "any") params.set(key, String(value));
    }
    return params.toString();
}

export async function listAdminCatalogProfessors(signal: AbortSignal | undefined, query: AdminCatalogProfessorQuery) {
    return adminFetch<AdminCatalogProfessorListResponse>(`/professors?${queryString({...query, limit: 50})}`, {signal});
}

export async function getAdminCatalogProfessor(email: string, signal?: AbortSignal) {
    return adminFetch<{ professor: AdminCatalogProfessorDetail }>(`/professors/${encodeURIComponent(email)}`, {signal});
}

export async function updateAdminCatalogProfessor(email: string, body: AdminCatalogProfessorUpdate) {
    return adminFetch<{ professor: AdminCatalogProfessorDetail }>(`/professors/${encodeURIComponent(email)}`, {
        method: "POST",
        body: JSON.stringify(body),
    });
}

export async function mergeAdminCatalogProfessor(email: string, body: { target_email: string; note?: string }) {
    return adminFetch<{ professor: AdminCatalogProfessorDetail; moved_review_count: number }>(`/professors/${encodeURIComponent(email)}/merge`, {
        method: "POST",
        body: JSON.stringify(body),
    });
}

export async function listAdminCatalogCourses(
    signal: AbortSignal | undefined,
    query: { search?: string; sort?: "views" | "files" | "tag"; offset?: number },
) {
    return adminFetch<AdminCatalogCourseListResponse>(`/courses?${queryString({...query, limit: 50})}`, {signal});
}

export async function updateAdminCatalogCourse(tag: string, body: { name: string; note?: string }) {
    return adminFetch<{ course: AdminCatalogCourse }>(`/courses/${encodeURIComponent(tag)}`, {
        method: "POST",
        body: JSON.stringify(body),
    });
}

export async function getAdminQueueCounts(signal?: AbortSignal) {
    return adminFetch<AdminQueueCounts>("/queue-counts", {signal});
}

export async function getAdminOverview(signal?: AbortSignal) {
    return adminFetch<AdminOverview>("/overview", {signal});
}

export async function listAdminActivity(options: { type?: AdminActivityType; limit?: number; offset?: number }, signal?: AbortSignal) {
    return adminFetch<{ entries: AdminActivityEntry[]; has_more: boolean }>(`/activity?${queryString(options)}`, {signal});
}

export async function searchAdmin(query: string, signal?: AbortSignal) {
    return adminFetch<{ results: AdminSearchResult[] }>(`/search?${queryString({q: query})}`, {signal});
}

type FeedQuery = { visible?: "any" | "visible" | "hidden"; search?: string; limit?: number; offset?: number };

export async function listAdminReviewReplies(query: FeedQuery & { open_reports?: "has" }, signal?: AbortSignal) {
    return adminFetch<{ replies: AdminReviewReplySummary[]; has_more: boolean }>(`/review-replies?${queryString(query)}`, {signal});
}

/** The photos on reviews, or with all_uploads every photo that was ever uploaded. */
export async function listAdminReviewPhotos(query: FeedQuery & { all_uploads?: boolean }, signal?: AbortSignal) {
    return adminFetch<{ attachments: AdminReviewAttachmentSummary[]; has_more: boolean }>(`/review-attachments?${queryString(query)}`, {signal});
}

export type AdminDeleteReviewPhotosResponse = {
    deleted_ids: string[];
    /** Shown on a review, so they have to be hidden first. */
    in_use_ids: string[];
    /** The stored file couldn't be deleted, so they were kept. */
    failed_ids: string[];
};

/** Deletes photos and their stored files for good. */
export async function deleteAdminReviewPhotos(ids: string[]) {
    return adminFetch<AdminDeleteReviewPhotosResponse>("/review-attachments/delete", {method: "POST", body: JSON.stringify({ids})});
}

/** Deletes an account. What the student posted stays, without the account. */
export async function eraseAdminUser(id: string) {
    return adminFetch<{ success: boolean }>(`/users/${encodeURIComponent(id)}/erase`, {method: "POST"});
}

export async function createAdminReason(body: { label: string; policy_area: string }) {
    return adminFetch<AdminReasonResponse>("/reasons", {method: "POST", body: JSON.stringify(body)});
}

export async function listAdminReasons(signal?: AbortSignal) {
    return adminFetch<AdminReasonsResponse>("/reasons", {signal});
}

export async function updateAdminReason(
    code: string,
    body: {
        code: string;
        label: string;
        policy_area: string;
        policy_reference?: string;
        active: boolean;
        sort_order: number;
    },
) {
    return adminFetch<AdminReasonResponse>(`/reasons/${encodeURIComponent(code)}`, {
        method: "POST",
        body: JSON.stringify(body),
    });
}

export async function getAdminSession(signal?: AbortSignal) {
    return adminFetch<AdminSessionResponse>("/session", {signal});
}

export async function listAdminReviews(filters: AdminReviewFilters, page: { limit?: number; offset?: number } = {}, signal?: AbortSignal) {
    return adminFetch<AdminReviewListResponse>(`/reviews?${queryString({...filters, limit: 50, ...page})}`, {signal});
}

export async function listAdminSuspiciousReviewPairs(signal?: AbortSignal, filters?: AdminSuspiciousReviewFilters) {
    const params = new URLSearchParams({limit: "100"});
    if (filters) {
        for (const [key, value] of Object.entries(filters)) {
            if (value !== "") {
                params.set(key, String(value));
            }
        }
    }
    return adminFetch<AdminSuspiciousReviewPairListResponse>(`/reviews/suspicious?${params.toString()}`, {signal});
}

export async function listAdminSuspiciousReviewRatingPairs(signal?: AbortSignal, filters?: AdminSuspiciousReviewRatingFilters) {
    const params = new URLSearchParams({limit: "100"});
    if (filters) {
        for (const [key, value] of Object.entries(filters)) {
            if (value !== "" && !(key === "value" && value === "any")) {
                params.set(key, String(value));
            }
        }
    }
    return adminFetch<AdminSuspiciousReviewRatingPairListResponse>(`/review-ratings/suspicious?${params.toString()}`, {signal});
}

export async function deleteAdminReviewRatings(
    body: {
        ratings: { review_id: string; session_id: string }[];
        note?: string;
    },
) {
    return adminFetch<AdminDeleteReviewRatingsResponse>("/review-ratings/delete", {
        method: "POST",
        body: JSON.stringify(body),
    });
}

// Files that passed the malware scan and still need a decision.
export async function listCourseFilesReadyForReview(offset: number, signal?: AbortSignal) {
    const params = new URLSearchParams({needs_attention: "true", scan_status: "clean", limit: "50", offset: String(offset)});
    return adminFetch<AdminCourseFileListResponse>(`/course-files?${params.toString()}`, {signal});
}

export async function listAdminCourseFiles(filters: AdminCourseFileFilters, page: { limit?: number; offset?: number } = {}, signal?: AbortSignal) {
    return adminFetch<AdminCourseFileListResponse>(`/course-files?${queryString({...filters, limit: 50, ...page})}`, {signal});
}

export async function listAdminProfessorRequests(
    signal?: AbortSignal,
    options: {
        status?: AdminProfessorRequestStatusFilter;
        duplicate?: AdminProfessorRequestDuplicateFilter;
        search?: string;
        limit?: number;
        offset?: number;
    } = {},
) {
    const params = new URLSearchParams({
        status: options.status || "pending",
        duplicate: options.duplicate || "all",
        limit: String(options.limit ?? 100),
        offset: String(options.offset ?? 0),
    });
    const search = options.search?.trim();
    if (search) params.set("search", search);
    return adminFetch<AdminProfessorRequestListResponse>(`/professor-requests?${params.toString()}`, {signal});
}

export async function decideAdminProfessorRequestGroup(requestId: string, body: AdminProfessorRequestDecisionBody) {
    return adminFetch<AdminProfessorRequestGroupDecisionResponse>(`/professor-requests/${encodeURIComponent(requestId)}/group-decision`, {
        method: "POST",
        body: JSON.stringify(body),
    });
}

export async function getAdminReview(reviewId: string, signal?: AbortSignal) {
    return adminFetch<{ review: AdminReview }>(`/reviews/${encodeURIComponent(reviewId)}`, {signal});
}

export async function getAdminCourseFile(fileId: string, signal?: AbortSignal) {
    return adminFetch<{ file: AdminCourseFileSummary }>(`/course-files/${encodeURIComponent(fileId)}`, {signal});
}

// Signed, IP-locked link that expires after 15 minutes. Fetch a fresh one per click.
export async function getAdminCourseFileLink(fileId: string, mode: "preview" | "download") {
    return adminFetch<{ url: string; expires_at: string }>(`/course-files/${encodeURIComponent(fileId)}/link?mode=${mode}`);
}

export async function getAdminCourseFileContent(fileId: string) {
    const response = await adminRequest(`/course-files/${encodeURIComponent(fileId)}/content`);
    return response.arrayBuffer();
}

/** The PDF copy of an Office file. */
export async function getAdminCourseFilePreview(fileId: string) {
    const response = await adminRequest(`/course-files/${encodeURIComponent(fileId)}/preview`);
    return response.arrayBuffer();
}

export async function getAdminReviewReply(replyId: string, signal?: AbortSignal) {
    return adminFetch<AdminReviewReplyResponse>(`/review-replies/${encodeURIComponent(replyId)}`, {signal});
}

export async function getAdminSessionDetail(sessionId: string, signal?: AbortSignal) {
    return adminFetch<AdminSessionDetailResponse>(`/sessions/${encodeURIComponent(sessionId)}`, {signal});
}

export async function getAdminUserDetail(userId: string, signal?: AbortSignal) {
    return adminFetch<AdminUserDetailResponse>(`/users/${encodeURIComponent(userId)}`, {signal});
}

export async function getAdminIPDetail(address: string, signal?: AbortSignal) {
    return adminFetch<AdminIPDetailResponse>(`/ip-addresses/lookup?address=${encodeURIComponent(address)}`, {signal});
}

export async function setReviewVisibility(
    reviewId: string,
    body: { visible: boolean; reason_code?: string; note?: string; resolve_reports?: boolean },
) {
    return adminFetch<AdminDecisionResponse>(`/reviews/${encodeURIComponent(reviewId)}/visibility`, {
        method: "POST",
        body: JSON.stringify(body),
    });
}

export async function hideSuspiciousReviewPairs(
    body: {
        pairs: { review_1_id: string; review_2_id: string }[];
        keep_reviews?: { review_id: string }[];
        /** Hide every review in each group instead of keeping one. */
        hide_all?: boolean;
        note?: string;
        resolve_reports?: boolean;
    },
) {
    return adminFetch<AdminBulkPairDecisionResponse>("/reviews/suspicious/hide-pairs", {
        method: "POST",
        body: JSON.stringify(body),
    });
}

/** Undoes the last decision on a review, and opens the reports it closed again. */
export async function reopenReview(reviewId: string) {
    return adminFetch<AdminDecisionResponse>(`/reviews/${encodeURIComponent(reviewId)}/reopen`, {method: "POST", body: "{}"});
}

/** Shows a review first on the professor's page, in place of the one pinned before. */
export async function pinReview(reviewId: string, pinned: boolean) {
    return adminFetch<AdminDecisionResponse>(`/reviews/${encodeURIComponent(reviewId)}/pin`, {method: "POST", body: JSON.stringify({pinned})});
}

export async function setCourseFileVisibility(
    fileId: string,
    body: { visible: boolean; reason_code?: string; note?: string; include_copies?: boolean },
) {
    return adminFetch<AdminCourseFileDecisionResponse>(`/course-files/${encodeURIComponent(fileId)}/visibility`, {
        method: "POST",
        body: JSON.stringify(body),
    });
}

// Undoes a decision and returns the file to the queue.
export async function reopenCourseFile(fileId: string, visible: boolean) {
    return adminFetch<AdminCourseFileDecisionResponse>(`/course-files/${encodeURIComponent(fileId)}/reopen`, {
        method: "POST",
        body: JSON.stringify({visible}),
    });
}

export async function rescanCourseFile(fileId: string) {
    return adminFetch<AdminCourseFileDecisionResponse>(`/course-files/${encodeURIComponent(fileId)}/rescan`, {
        method: "POST",
        body: JSON.stringify({}),
    });
}

export async function setReviewReplyVisibility(
    replyId: string,
    body: { visible: boolean; reason_code?: string; note?: string },
) {
    return adminFetch<AdminReplyDecisionResponse>(`/review-replies/${encodeURIComponent(replyId)}/visibility`, {
        method: "POST",
        body: JSON.stringify(body),
    });
}

/** Undoes the last decision on a reply, and opens the reports it closed again. */
export async function reopenReviewReply(replyId: string) {
    return adminFetch<AdminReplyDecisionResponse>(`/review-replies/${encodeURIComponent(replyId)}/reopen`, {method: "POST", body: "{}"});
}

export async function setReviewAttachmentVisibility(
    attachmentId: string,
    body: { visible: boolean; reason_code?: string; note?: string },
) {
    return adminFetch<AdminDecisionResponse>(`/review-attachments/${encodeURIComponent(attachmentId)}/visibility`, {
        method: "POST",
        body: JSON.stringify(body),
    });
}

async function adminFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
    const response = await adminRequest(path, init);

    if (response.status === 204) {
        return undefined as T;
    }

    return response.json() as Promise<T>;
}

async function adminRequest(path: string, init: RequestInit = {}) {
    const method = init.method || "GET";
    const headers = new Headers(init.headers);

    if (init.body && !headers.has("Content-Type")) {
        headers.set("Content-Type", "application/json");
    }

    if (!isSafeMethod(method) && !headers.has("X-Csrf-Token")) {
        const token = getCookie(csrfCookieName);
        if (token) {
            headers.set("X-Csrf-Token", token);
        }
    }

    const response = await fetch(`${adminEndpoint}${path}`, {
        ...init,
        method,
        headers,
        credentials: "include",
    });

    if (!response.ok) {
        if (response.status === 401 || response.status === 403) {
            dispatchAdminAuthLost(response.status);
        }
        throw await apiError(response);
    }

    return response;
}

async function apiError(response: Response) {
    try {
        const data = await response.json() as { message?: string; code?: string };
        return new AdminApiError(data.message || response.statusText, response.status, data.code);
    } catch {
        return new AdminApiError(response.statusText || "Request failed", response.status);
    }
}

function getCookie(name: string) {
    const prefix = `${encodeURIComponent(name)}=`;
    return document.cookie
        .split(";")
        .map(cookie => cookie.trim())
        .find(cookie => cookie.startsWith(prefix))
        ?.slice(prefix.length);
}

function stripTrailingSlash(value: string) {
    return value.replace(/\/+$/, "");
}

function isSafeMethod(method: string) {
    return ["GET", "HEAD", "OPTIONS"].includes(method.toUpperCase());
}
