import {EMOJI_LIST} from "../generated/emoji_list.ts";

export type PickerEmoji = {
    emoji: string;
    name: string;
    searchText: string;
};

export type PickerGroup = {
    name: string;
    emojis: PickerEmoji[];
};

/** How the generated file stores the picker: each emoji with its name and more words to find it by. */
export type PickerData = {name: string; emojis: string[][]}[];

export const SKIN_TONES = [
    {tone: "", name: "Default"},
    {tone: "🏻", name: "Light"},
    {tone: "🏼", name: "Medium-light"},
    {tone: "🏽", name: "Medium"},
    {tone: "🏾", name: "Medium-dark"},
    {tone: "🏿", name: "Dark"},
];

const TONE = /[\u{1F3FB}-\u{1F3FF}]/gu;

const plain = (emoji: string) => emoji.replace(TONE, "").replace(/\uFE0F/g, "");

// Each emoji that comes in skin tones, by its plain form and the tone. People with two different tones aren't here.
const tonedEmojis = new Map<string, string>();

for (const emoji of EMOJI_LIST.split(" ")) {
    const tones = new Set(emoji.match(TONE));

    if (tones.size === 1) {
        tonedEmojis.set(plain(emoji) + [...tones][0], emoji);
    }
}

/** The emoji in a skin tone, or unchanged if it doesn't come in one. */
export const withSkinTone = (emoji: string, tone: string) => tonedEmojis.get(plain(emoji) + tone) ?? emoji;

const normalize = (text: string) => text.toLowerCase().normalize("NFKD").replace(/\p{M}/gu, "");

export const readPickerData = (data: PickerData): PickerGroup[] => data.map(({name, emojis}) => ({
    name,
    emojis: emojis.map(([emoji, name, words]) => ({emoji, name, searchText: normalize(`${emoji} ${name} ${words}`)})),
}));

/** Finds the emojis that have every word of the search. */
export function searchEmojis(groups: PickerGroup[], query: string) {
    const terms = normalize(query).split(/\s+/).filter(Boolean);

    return groups.flatMap(group => group.emojis).filter(({searchText}) => terms.every(term => searchText.includes(term)));
}
