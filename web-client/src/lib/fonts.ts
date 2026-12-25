declare global {
    interface Window {
        /** What the first page is drawn in. Chosen in index.html, for the device and the page. */
        pageFonts?: string[];
    }
}

// The page waits this long for its font before settling for the device's own.
const LONGEST_WAIT = 1500;
const PLANNER_FONTS = [400, 500, 600, 700].map((weight) => `${weight} 16px Montserrat`);
const pageFonts = window.pageFonts ?? [];

const load = (fonts: string[]) => Promise.all(fonts.map((font) => document.fonts.load(font)));

// Normal on a refresh, where index.html has already taken them from the browser's cache.
export function fontsLoaded() {
    return !document.fonts?.check || pageFonts.every((font) => document.fonts.check(font));
}

// Drawing text first and swapping the font a moment later makes every line on the page change size.
// index.html already asked for the files, so they are normally here before the code is.
export function fontsReady() {
    if (!document.fonts?.load) return Promise.resolve();

    const timeout = new Promise((resolve) => window.setTimeout(resolve, LONGEST_WAIT));

    return Promise.race([load(pageFonts), timeout]).catch(() => undefined);
}

/** Apple devices only need all of these for the planner. */
export function loadPlannerFonts() {
    if (!document.fonts?.load) return Promise.resolve();

    return load(PLANNER_FONTS).catch(() => undefined);
}
