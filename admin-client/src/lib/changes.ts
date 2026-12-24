import {useEffect, useRef} from "react";
import type {AdminCatalogProfessorDetail, AdminCourseFileSummary, AdminReview, AdminReviewReply} from "@/lib/admin_api";

// The details panel opens over any page. When something is changed in it, the page
// underneath updates its own copy, and the counts in the sidebar are loaded again.
export type Change =
    | { kind: "review"; review: AdminReview }
    | { kind: "reply"; reply: AdminReviewReply }
    | { kind: "file"; file: AdminCourseFileSummary }
    | { kind: "professor"; email: string; professor: AdminCatalogProfessorDetail | null }
    | { kind: "other" };

const listeners = new Set<(change: Change) => void>();

export function announce(change: Change) {
    listeners.forEach(listener => listener(change));
}

export function useChanges(onChange: (change: Change) => void) {
    const latest = useRef(onChange);
    latest.current = onChange;
    useEffect(() => {
        const listener = (change: Change) => latest.current(change);
        listeners.add(listener);
        return () => {
            listeners.delete(listener);
        };
    }, []);
}
