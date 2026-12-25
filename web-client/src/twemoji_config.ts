// A fixed version, so the pictures only change with a deploy. After raising it, run `npm run sync-emojis`.
export const TWEMOJI_VERSION = "17.0.3";

export const getTwemojiSvgUrl = (code: string) => {
    return `https://cdn.jsdelivr.net/gh/jdecked/twemoji@${TWEMOJI_VERSION}/assets/svg/${code}.svg`;
}
