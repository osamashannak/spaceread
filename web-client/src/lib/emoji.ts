import {EMOJI_LIST} from "../generated/emoji_list.ts";
import {getTwemojiSvgUrl} from "../twemoji_config.ts";
import {hasSystemEmoji} from "./system_emoji.ts";

type EmojiTextMatch = {
    emoji: string;
    index: number;
    endIndex: number;
};

const JOINER = "\u200D";
const EMOJI_STYLE = "\uFE0F";

// Anything shaped like an emoji: 1️⃣, 🇦🇪, 🏴󠁧󠁢󠁷󠁬󠁳󠁿, 👍🏽 or 👩‍🏫. The list decides whether it really is one.
const EMOJI_SHAPE = /[#*0-9]\uFE0F?\u20E3|[\u{1F1E6}-\u{1F1FF}]{2}|\u{1F3F4}[\u{E0020}-\u{E007F}]+|[©®\u203C-\u3299\u{1F000}-\u{1FAFF}](?:\uFE0F|[\u{1F3FB}-\u{1F3FF}])?(?:\u200D[\u203C-\u3299\u{1F000}-\u{1FAFF}](?:\uFE0F|[\u{1F3FB}-\u{1F3FF}])?)*/gu;

const withoutStyle = (text: string) => text.replace(/\uFE0F/g, "");

// Some keyboards leave out the invisible style character, so emojis are looked up without it.
const emojisByText = new Map(EMOJI_LIST.split(" ").map(emoji => [withoutStyle(emoji), emoji]));

function findEmoji(text: string) {
    const emoji = emojisByText.get(withoutStyle(text));

    // On its own, a symbol like ❤ or ™ is normal text until the style character makes it an emoji.
    return emoji === text + EMOJI_STYLE && !text.includes(JOINER) ? undefined : emoji;
}

/** The longest emoji at the start of the text. When a combination doesn't exist, its first part still counts. */
function findLongestEmoji(shape: string) {
    const parts = shape.split(JOINER);

    for (let count = parts.length; count > 0; count--) {
        const text = parts.slice(0, count).join(JOINER);
        const emoji = findEmoji(text);

        if (emoji) return {emoji, length: text.length};
    }

    const [first] = shape;
    const emoji = findEmoji(first);

    return emoji ? {emoji, length: first.length} : null;
}

export function findFirstEmoji(text: string, from = 0): EmojiTextMatch | null {
    EMOJI_SHAPE.lastIndex = from;

    for (let shape = EMOJI_SHAPE.exec(text); shape; shape = EMOJI_SHAPE.exec(text)) {
        const found = findLongestEmoji(shape[0]);

        if (found) {
            return {emoji: found.emoji, index: shape.index, endIndex: shape.index + found.length};
        }

        const [first] = shape[0];
        EMOJI_SHAPE.lastIndex = shape.index + first.length;
    }

    return null;
}

/** Like findFirstEmoji, but skips the ones that the device shows itself. */
export function findFirstPicture(text: string, from = 0) {
    let match = findFirstEmoji(text, from);

    while (match && hasSystemEmoji(match.emoji)) {
        match = findFirstEmoji(text, match.endIndex);
    }

    return match;
}

/** The name of an emoji's picture. Twemoji keeps the style character only in joined emojis. */
export function getEmojiCode(emoji: string) {
    // The one picture that doesn't follow the rule.
    if (emoji === "👁️‍🗨️") return "1f441-200d-1f5e8";

    const text = emoji.includes(JOINER) ? emoji : withoutStyle(emoji);

    return Array.from(text, character => character.codePointAt(0)!.toString(16)).join("-");
}

/** The emoji that a picture's name stands for. */
export function emojiFromCode(code: string) {
    const text = String.fromCodePoint(...code.split("-").map(part => parseInt(part, 16)));

    return emojisByText.get(withoutStyle(text)) ?? text;
}

export const getEmojiUrl = (emoji: string) => getTwemojiSvgUrl(getEmojiCode(emoji));

function createEmojiImage(emoji: string) {
    const image = document.createElement("img");

    image.alt = emoji;
    image.className = "emoji";
    image.draggable = false;
    image.src = getEmojiUrl(emoji);

    return image;
}

function replaceEmojis(node: Text) {
    const text = node.data;
    const parts: Array<string | HTMLImageElement> = [];
    let end = 0;

    for (let match = findFirstPicture(text); match; match = findFirstPicture(text, end)) {
        parts.push(text.slice(end, match.index), createEmojiImage(match.emoji));
        end = match.endIndex;
    }

    if (parts.length > 0) {
        node.replaceWith(...parts.filter(Boolean), text.slice(end));
    }
}

/** Replaces the emojis in an element's text with pictures, except on Apple devices. */
export function parseText(element: HTMLElement) {
    const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
    const textNodes: Text[] = [];

    while (walker.nextNode()) {
        textNodes.push(walker.currentNode as Text);
    }

    textNodes.forEach(replaceEmojis);
}
