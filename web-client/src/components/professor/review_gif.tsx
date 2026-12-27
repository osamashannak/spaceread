import {useState} from "react";
import styles from "../../styles/components/professor/review.module.scss";

// A GIF picked from the GIF search. Its size isn't known until it arrives, so its height is always the same, and
// only its width changes then. That way nothing below it moves.
export default function ReviewGif({url, inReply = false}: { url: string, inReply?: boolean }) {
    const [status, setStatus] = useState<"waiting" | "loaded" | "failed">("waiting");

    return (
        <div className={`${styles.gif} ${inReply ? styles.replyGif : ""} ${status === "loaded" ? styles.gifLoaded : ""}`}>
            {status === "failed"
                ? <span>GIF unavailable</span>
                : <img src={url} draggable={false} alt="" onLoad={() => setStatus("loaded")} onError={() => setStatus("failed")}/>}
        </div>
    );
}
