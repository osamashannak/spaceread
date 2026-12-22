import {reportReview} from "../../api/professor.ts";
import ReportModal from "./report_modal.tsx";

const reportCategories = [
    "Personal attack or character insult",
    "Profanity, slurs, or abusive language",
    "Accusation of illegal conduct",
    "Allegation of bias or favoritism",
    "Fake-review manipulation claim",
    "Threat or intent to harm",
    "Privacy concern",
    "Spam, gibberish, duplicate, or not a genuine review",
    "Question rather than a review",
];

export default function ReportReviewModal(props: {
    reviewId: string,
    onClose: () => void,
}) {
    return (
        <ReportModal
            title="Report Review"
            description="Select the issue that best matches this review."
            categories={reportCategories}
            onClose={props.onClose}
            onReport={async (category, details) => {
                const sent = await reportReview(props.reviewId, details ? `${category}: ${details}` : category);
                return sent ? undefined : "Failed to report review. Please try again later.";
            }}
        />
    );
}
