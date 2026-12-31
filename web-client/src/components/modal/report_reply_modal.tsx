import {reportReply} from "../../api/professor.ts";
import ReportModal from "./report_modal.tsx";

// The admin site suggests a reason for each of these (admin-client/src/lib/labels.ts).
const reportCategories = [
    "Personal attack or character insult",
    "Profanity, slurs, or abusive language",
    "Accusation of illegal conduct",
    "Allegation of bias or favoritism",
    "Threat or intent to harm",
    "Trying to identify or pressure someone",
    "Privacy concern",
    "Spam or off-topic",
];

export default function ReportReplyModal(props: {
    replyId: string,
    onClose: () => void,
}) {
    return (
        <ReportModal
            title="Report Reply"
            description="Select the issue that best matches this reply."
            categories={reportCategories}
            maxDetailsLength={500}
            onClose={props.onClose}
            onReport={(category, details) => reportReply(props.replyId, details ? `${category}: ${details}` : category)}
        />
    );
}
