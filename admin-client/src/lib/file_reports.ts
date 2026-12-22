// Must match the report reasons accepted by the course service.
const labels: Record<string, string> = {
    harmful: "Harmful or unsafe file",
    wrong_course: "Wrong course",
    exam_leak: "Leaked exam or answers",
    copyright: "Copyrighted material",
    personal_info: "Personal information",
    other: "Something else",
};

export function fileReportReasonLabel(reason: string) {
    return labels[reason] || reason;
}
