import type {AdminReason} from "@/lib/admin_api";

// The reasons that usually apply to files come first, so they get the low number keys.
const fileReasons = ["copyright_or_file_policy", "irrelevant_or_low_quality", "personal_or_sensitive_info", "spam"];

export function sortFileReasons(reasons: AdminReason[]) {
    const rank = (code: string) => {
        const index = fileReasons.indexOf(code);
        return index < 0 ? fileReasons.length : index;
    };
    return [...reasons].sort((a, b) => rank(a.code) - rank(b.code) || a.sort_order - b.sort_order);
}
