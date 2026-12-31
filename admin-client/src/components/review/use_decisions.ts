import {useCallback} from "react";
import {useToast} from "@/components/ui/toast";
import {type AdminReview, type AdminReviewReply, reopenReview, reopenReviewReply, setReviewReplyVisibility, setReviewVisibility} from "@/lib/admin_api";
import {announce} from "@/lib/changes";
import {count, errorMessage} from "@/lib/format";

/** Decides on one review or reply, tells the rest of the page, and offers to undo it. */
export function useDecisions() {
    const toast = useToast();

    const undoReview = useCallback(async (id: string) => {
        const {review} = await reopenReview(id);
        announce({kind: "review", review});
        return review;
    }, []);

    const decideReview = useCallback(async (target: AdminReview, visible: boolean, reasonCode?: string) => {
        const {review, resolved_report_count: closed} = await setReviewVisibility(target.id, {visible, reason_code: reasonCode});
        announce({kind: "review", review});
        const result = visible ? (target.visible ? "Review kept public" : "Review is public now") : (target.visible ? "Review hidden" : "Review stays hidden");
        toast(closed > 0 ? `${result}, ${count(closed, "report")} closed` : result, () => {
            undoReview(review.id).then(() => toast("Decision undone")).catch((err: unknown) => toast(errorMessage(err)));
        });
        return review;
    }, [toast, undoReview]);

    const decideReply = useCallback(async (target: AdminReviewReply, visible: boolean, reasonCode?: string) => {
        const {reply, resolved_report_count: closed = 0} = await setReviewReplyVisibility(target.id, {visible, reason_code: reasonCode});
        announce({kind: "reply", reply});
        const result = !visible ? "Reply hidden" : target.visible ? "Reply kept public" : "Reply is public now";
        toast(closed > 0 ? `${result}, ${count(closed, "report")} closed` : result, () => {
            reopenReviewReply(target.id)
                .then(response => {
                    announce({kind: "reply", reply: response.reply});
                    toast("Decision undone");
                })
                .catch((err: unknown) => toast(errorMessage(err)));
        });
        return reply as AdminReviewReply;
    }, [toast]);

    return {decideReview, undoReview, decideReply};
}
