import type {PDFDocumentProxy, PDFPageProxy} from "pdfjs-dist";

/** One piece of text as the PDF places it. Positions are shares of the page's size. */
type Run = {
    text: string;
    endsLine: boolean;
    rtl: boolean;
    font: string;
    origin: [number, number];
    along: [number, number];
    top: [number, number];
    bottom: [number, number];
};

export type PageText = {
    /** The page's text in reading order, folded so that searching ignores case and accents. */
    text: string;
    /** The run and the place in it that each character of text comes from. */
    runOf: Run[];
    offsetOf: number[];
};

export type TextMatch = { page: number; start: number; end: number };

/** Reads the text of every page. Scanned pages have none. */
export async function readPdfText(pdf: PDFDocumentProxy, cancelled: () => boolean) {
    const pages: PageText[] = [];
    for (let number = 1; number <= pdf.numPages && !cancelled(); number++) {
        pages.push(await pdf.getPage(number).then(readPage).catch(() => foldRuns([])));
    }
    return pages;
}

export function findMatches(pages: PageText[], query: string) {
    const needle = foldRuns([{text: query}]).text.trim();
    const matches: TextMatch[] = [];
    if (!needle) return matches;
    pages.forEach(({text}, index) => {
        for (let start = text.indexOf(needle); start >= 0; start = text.indexOf(needle, start + needle.length)) {
            matches.push({page: index + 1, start, end: start + needle.length});
        }
    });
    return matches;
}

/** Where a match is on its page, as CSS percentages. A match over two lines has two boxes. */
export function matchBoxes({runOf, offsetOf}: PageText, {start, end}: TextMatch) {
    const boxes: Box[] = [];
    for (let from = start; from < end;) {
        const run = runOf[from];
        let to = from + 1;
        while (to < end && runOf[to] === run) to++;
        const last = offsetOf[to - 1];
        const lastLength = (run.text.codePointAt(last) ?? 0) > 0xffff ? 2 : 1;
        let shares = [widthBefore(run, offsetOf[from]), widthBefore(run, last + lastLength)];
        if (run.rtl) shares = shares.map(share => 1 - share);
        if (shares[0] !== shares[1]) {
            const corners = shares.flatMap(share => [run.top, run.bottom].map(edge =>
                [0, 1].map(axis => run.origin[axis] + run.along[axis] * share + edge[axis])));
            const xs = corners.map(corner => corner[0]);
            const ys = corners.map(corner => corner[1]);
            const box = {left: Math.min(...xs), top: Math.min(...ys), right: Math.max(...xs), bottom: Math.max(...ys)};
            // Many files place a word's letters one by one; show those as one box.
            const previous = boxes[boxes.length - 1];
            if (previous && isBeside(previous, box)) {
                previous.left = Math.min(previous.left, box.left);
                previous.top = Math.min(previous.top, box.top);
                previous.right = Math.max(previous.right, box.right);
                previous.bottom = Math.max(previous.bottom, box.bottom);
            } else {
                boxes.push(box);
            }
        }
        from = to;
    }
    return boxes.map(({left, top, right, bottom}) =>
        ({left: percent(left), top: percent(top), width: percent(right - left), height: percent(bottom - top)}));
}

type Box = { left: number; top: number; right: number; bottom: number };

function isBeside(a: Box, b: Box) {
    const overlap = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
    const gap = Math.max(a.left, b.left) - Math.min(a.right, b.right);
    return overlap > Math.min(a.bottom - a.top, b.bottom - b.top) / 2 && gap < 0.02;
}

async function readPage(page: PDFPageProxy) {
    const {width, height, transform} = page.getViewport({scale: 1});
    const {items, styles} = await page.getTextContent();
    const runs: Run[] = [];
    let line: Run[] = [];
    for (const item of items) {
        if (!("str" in item)) continue;
        const [a, b, c, d, x, y] = multiply(transform, item.transform);
        const length = item.width * Math.hypot(transform[0], transform[1]) / (Math.hypot(a, b) || 1);
        const {ascent, descent, fontFamily} = styles[item.fontName] ?? {};
        line.push({
            text: item.str,
            endsLine: item.hasEOL,
            rtl: item.dir === "rtl",
            font: fontFamily || "sans-serif",
            origin: [x / width, y / height],
            along: [a * length / width, b * length / height],
            top: [c * (ascent || 0.8) / width, d * (ascent || 0.8) / height],
            bottom: [c * (descent || -0.2) / width, d * (descent || -0.2) / height],
        });
        if (item.hasEOL) {
            runs.push(...inReadingOrder(line));
            line = [];
        }
    }
    const result = foldRuns([...runs, ...inReadingOrder(line)]);
    // Some fonts give their letters private codes, which nobody can type. Count such a page as having no text.
    const privateCodes = result.text.match(/[\ue000-\uf8ff]/g)?.length ?? 0;
    return privateCodes > result.text.length / 2 ? foldRuns([]) : result;
}

/** Files often store the pieces of an Arabic line from left to right, so put them back in order. */
function inReadingOrder(line: Run[]) {
    const letters = (rtl: boolean) => line.reduce((sum, run) => sum + (run.rtl === rtl ? run.text.trim().length : 0), 0);
    if (letters(true) <= letters(false) || line.some(run => run.along[1] !== 0)) return line;
    const ordered: Run[] = [];
    let leftToRight: Run[] = [];
    for (const run of [...line].sort((a, b) => b.origin[0] - a.origin[0])) {
        if (run.rtl) {
            ordered.push(...leftToRight, run);
            leftToRight = [];
        } else {
            leftToRight.unshift(run); // Numbers and English words inside the line.
        }
    }
    return [...ordered, ...leftToRight];
}

/** Joins text so that what a person would type the same way becomes equal. */
function foldRuns<T extends { text: string; endsLine?: boolean }>(runs: T[]) {
    const chars: string[] = [];
    const runOf: T[] = [];
    const offsetOf: number[] = [];
    for (const run of runs) {
        let offset = 0;
        let wordStart = chars.length;
        // A space keeps words on two lines apart.
        for (const original of run.endsLine ? `${run.text} ` : run.text) {
            for (const char of foldChar(original).split("")) {
                const previous = chars[chars.length - 1];
                // Spaces inside Arabic words are common in PDFs, so spaces next to Arabic don't count.
                if (char === " " && (!previous || previous === " " || isArabic(previous))) {
                    wordStart = chars.length;
                    continue;
                }
                if (previous === " " && isArabic(char)) {
                    chars.pop();
                    runOf.pop();
                    offsetOf.pop();
                    wordStart = chars.length;
                }
                // The joined letters lam and alef often come out swapped, so always put alef first.
                let place = chars.length;
                while (char === "\u0627" && place > wordStart && chars[place - 1] === "\u0644") place--;
                chars.splice(place, 0, char);
                runOf.push(run);
                offsetOf.push(offset);
            }
            offset += original.length;
        }
    }
    return {text: chars.join(""), runOf, offsetOf};
}

function foldChar(char: string) {
    if (/\s/.test(char)) return " ";
    if (char < "\x80") return char < " " ? "" : char.toLowerCase();
    return char
        .normalize("NFKD")
        // Accents, Arabic vowel marks and hamzas, and the line that stretches Arabic words.
        .replace(/[\p{M}\u0640]/gu, "")
        .replace(/[\u2018\u2019]/g, "'")
        .replace(/[\u201c\u201d]/g, "\"")
        .replace(/[\u2010-\u2014\u2212]/g, "-")
        // Arabic letters that are often swapped, or that some fonts use in place of the usual ones.
        .replace(/[\u0649\u06cc]/g, "\u064a")
        .replace(/[\u0629\u06be\u06c1\u06d5]/g, "\u0647")
        .replace(/\u06a9/g, "\u0643")
        .toLowerCase();
}

function isArabic(char: string) {
    return /\p{Script=Arabic}/u.test(char);
}

let context: CanvasRenderingContext2D | null = null;

/** How much of a run's width comes before a character, measured in a similar font. */
function widthBefore({text, font}: Run, offset: number) {
    if (offset <= 0 || offset >= text.length) return offset <= 0 ? 0 : 1;
    context ??= document.createElement("canvas").getContext("2d");
    if (!context) return offset / text.length;
    context.font = `20px ${font}`;
    return context.measureText(text.slice(0, offset)).width / (context.measureText(text).width || 1);
}

function multiply(m: number[], n: number[]) {
    return [
        m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1],
        m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3],
        m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5],
    ];
}

function percent(share: number) {
    return `${share * 100}%`;
}
