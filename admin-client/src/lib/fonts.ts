declare global {
    interface Window {
        /** The fonts this device needs. Chosen in index.html, which also starts loading them. */
        pageFonts?: string[];
    }
}

// The page waits this long for its fonts before it uses the device's own.
const longestWaitMs = 1500;
const pageFonts = window.pageFonts ?? [];

/** Normal on a refresh, where the browser still has them. */
export function fontsLoaded() {
    return !document.fonts?.check || pageFonts.every(font => document.fonts.check(font));
}

/** Text that is drawn before its font is here changes size a moment later, which looks like a flicker. */
export function fontsReady() {
    const timeout = new Promise(resolve => window.setTimeout(resolve, longestWaitMs));
    return Promise.race([Promise.all(pageFonts.map(font => document.fonts.load(font))), timeout]).catch(() => undefined);
}
