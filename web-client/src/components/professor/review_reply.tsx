import styles from "../../styles/components/professor/review.module.scss";
import dayjs from "dayjs";
import {formatRelativeTime} from "../../utils.ts";
import {parseText} from "../../lib/emoji.ts";
import {ReviewReplyAPI} from "../../typed/professor.ts";
import {useEffect, useRef, useState} from "react";
import ReplyLike from "./reply_like.tsx";
import ReviewGif from "./review_gif.tsx";
import {deleteReply} from "../../api/professor.ts";
import {useDispatch} from "react-redux";
import {removeReply} from "../../redux/slice/professor_slice.ts";
import {useReply} from "../../context/reply.ts";
import ReplyComposeModal from "../modal/reply_compose_modal.tsx";
import ReportReplyModal from "../modal/report_reply_modal.tsx";
import {useModal} from "../../context/modal.ts";


export default function ReviewReply({reply, reviewId, op}: { reply: ReviewReplyAPI, reviewId: string, op: boolean }) {

    const [replyCompose, showReplyCompose] = useState(false);
    const replyTextRef = useRef<HTMLParagraphElement>(null);
    const context = useReply();
    const modal = useModal();

    const dispatch = useDispatch();

    useEffect(() => {
        if (!replyTextRef.current) return;

        parseText(replyTextRef.current);
    }, [reply.comment, reply.mention]);

    async function deleteReplyPressed() {

        const response = await deleteReply(reply.id);

        if (!response || !response.success) return;

        context.setReplies(context.replies.filter((r) => r.id !== reply.id));
        dispatch(removeReply({reviewId}));
    }

    return (
        <>
            <div className={`${styles.reply}  ${reply.fadeIn ? styles.fadeIn : ''}`}>
                <div className={styles.replyAuthor}>
                    <span>{reply.author}{reply.self && " (You)"}</span>
                    <div className={"text-separator"}>
                        <span>·</span>
                    </div>
                    <time
                        dateTime={reply.created_at.toString()}
                        title={dayjs(reply.created_at).format("MMM D, YYYY h:mm A")}
                        className={styles.time}
                    >{formatRelativeTime(new Date(reply.created_at))}</time>
                    {reply.op && <>
                        <div className={"text-separator"}>
                            <span>·</span>
                        </div>
                        <span className={styles.authorText}>Author</span></>}
                </div>
                {reply.gif ?
                    <ReviewGif key={reply.gif} url={reply.gif} inReply/>
                    : <div>
                        <p dir={"auto"} className={styles.replyText} ref={replyTextRef}>{reply.mention &&
                            <span className={styles.mention}>@{reply.mention} </span>}
                            <span dir={"auto"}>{reply.comment}</span>
                        </p>
                    </div>}
                <div className={styles.replyFooter}>
                    <div className={styles.footerButtons}>
                        <button type="button" className={styles.replyButton} onClick={() => {
                            showReplyCompose(!replyCompose)
                        }}>
                            <span>Reply</span>
                        </button>
                        <div className={"text-separator"}>
                            <span>·</span>
                        </div>
                        {reply.self ?
                            <button type="button" className={styles.replyButton} onClick={deleteReplyPressed}>
                                <span>Delete</span>
                            </button>
                            : <button type="button" className={styles.replyButton}
                                      onClick={() => modal.openModal(ReportReplyModal, {replyId: reply.id})}>
                                <span>Report</span>
                            </button>}
                    </div>
                    <ReplyLike id={reply.id} likes={reply.like_count} self={reply.liked}/>
                </div>
            </div>
            {replyCompose &&
                <ReplyComposeModal id={reply.id} author={reply.author} comment={reply.comment} mention={reply.id}
                              created_at={reply.created_at} replyMention={reply.mention}
                              showReplyCompose={showReplyCompose} reviewId={reviewId}
                              op={op}/>}
        </>
    )
}
