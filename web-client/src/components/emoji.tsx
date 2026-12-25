import {getEmojiUrl} from "../lib/emoji.ts";
import {hasSystemEmoji, systemEmojiSize} from "../lib/system_emoji.ts";

/** An emoji in a square. Without a label it's only decoration. */
export default function Emoji({emoji, label = "", size, lazy = false}: {emoji: string; label?: string; size: number; lazy?: boolean}) {
    if (!hasSystemEmoji(emoji)) {
        return <img data-emoji="" src={getEmojiUrl(emoji)} alt={label} width={size} height={size} loading={lazy ? "lazy" : undefined} draggable={false}/>;
    }

    // Not a span, because the planner has styles for the ones in its buttons.
    return (
        <i
            data-emoji=""
            className="system-emoji"
            role={label ? "img" : undefined}
            aria-label={label || undefined}
            aria-hidden={label ? undefined : true}
            style={{fontSize: systemEmojiSize(size), height: size, lineHeight: `${size}px`, width: size}}
        >{emoji}</i>
    );
}
