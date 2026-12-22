import {reportFile} from "../../api/course.ts";
import ReportModal from "./report_modal.tsx";

// The values must match the report reasons accepted by the course service.
const reasons: Record<string, string> = {
    "Harmful or unsafe file": "harmful",
    "Wrong course": "wrong_course",
    "Leaked exam or answers": "exam_leak",
    "Copyrighted material": "copyright",
    "Contains personal information": "personal_info",
    "Something else": "other",
};

export default function ReportFileModal(props: {
    fileId: number,
    fileName: string,
    onClose: () => void,
}) {
    return (
        <ReportModal
            title="Report File"
            description={`What's wrong with "${props.fileName}"?`}
            categories={Object.keys(reasons)}
            maxDetailsLength={500}
            onClose={props.onClose}
            onReport={async (category, details) => {
                const result = await reportFile(props.fileId, reasons[category], details);
                return result.ok ? undefined : result.message;
            }}
        />
    );
}
