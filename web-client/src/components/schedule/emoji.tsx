import SiteEmoji from "../emoji.tsx";
import {emojiFromCode} from "../../lib/emoji.ts";

/** An emoji by the name of its picture. Without a label it's only decoration. */
export default function Emoji({code, label, size = 20}: {code: string; label?: string; size?: number}) {
    return <SiteEmoji emoji={emojiFromCode(code)} label={label} size={size}/>;
}
