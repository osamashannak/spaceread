// The same rule as for the fonts in index.html.
const isApple = /^(Mac|iP)/.test(navigator.platform);

const FONT_SIZE = 20;
const known = new Map<string, boolean>();
let context: CanvasRenderingContext2D | null | undefined;

function getContext() {
    if (context === undefined) {
        context = document.createElement("canvas").getContext("2d", {willReadFrequently: true});

        if (context) {
            context.canvas.width = context.canvas.height = 32;
            context.font = `${FONT_SIZE}px "Apple Color Emoji"`;
            context.textBaseline = "top";
        }
    }

    return context;
}

function averageColor(context: CanvasRenderingContext2D, emoji: string, color: string) {
    const {width, height} = context.canvas;
    context.clearRect(0, 0, width, height);
    context.fillStyle = color;
    context.fillText(emoji, 0, 0);

    const {data} = context.getImageData(0, 0, width, height);
    let total = 0;
    let visible = 0;

    for (let i = 0; i < data.length; i += 4) {
        const opacity = data[i + 3] / 255;
        total += (data[i] + data[i + 1] + data[i + 2]) / 3 * opacity;
        visible += opacity;
    }

    return visible > 1 ? total / visible : null;
}

function canDraw(emoji: string) {
    const context = getContext();
    if (!context) return true;

    // Without a combination like 👩‍🏫, the device draws its parts next to each other.
    if (context.measureText(emoji).width > context.measureText("😀").width * 1.5) return false;

    // Emojis have their own colors. The box that stands for an unknown one takes the color of the text.
    const black = averageColor(context, emoji, "#000");
    const white = averageColor(context, emoji, "#fff");

    return black !== null && white !== null && Math.abs(white - black) < 60;
}

/** Apple devices show their own emojis. Older ones don't have the newest, and get pictures of those like everyone else. */
export function hasSystemEmoji(emoji: string) {
    if (!isApple) return false;

    const drawable = known.get(emoji) ?? canDraw(emoji);
    known.set(emoji, drawable);

    return drawable;
}

/** The font size that makes an emoji this wide. They're wider than their font size on some devices. */
export function systemEmojiSize(width: number) {
    const measured = getContext()?.measureText("😀").width || FONT_SIZE;

    return width * FONT_SIZE / measured;
}
