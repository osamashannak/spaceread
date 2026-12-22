import {getTwemojiSvgUrl} from "../../twemoji_config.ts";

/** An emoji that looks the same on every device. Without a label it's only decoration. */
export default function Emoji({code, label = "", size = 20}: {code: string; label?: string; size?: number}) {
    return <img src={getTwemojiSvgUrl(code)} alt={label} width={size} height={size} draggable={false}/>;
}
