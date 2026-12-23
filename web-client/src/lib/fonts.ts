// The page waits this long for its font before settling for the device's own.
const LONGEST_WAIT = 1500;
const FONTS = [400, 500, 600, 700].map((weight) => `${weight} 16px Montserrat`);

// Normal on a refresh, where index.html has already taken them from the browser's cache.
export function fontsLoaded() {
    return !document.fonts?.check || FONTS.every((font) => document.fonts.check(font));
}

// Drawing text first and swapping the font a moment later makes every line on the page change size.
// The files are preloaded in index.html, so they are normally here before the code is.
export function fontsReady() {
    if (!document.fonts?.load) return Promise.resolve();

    const fonts = Promise.all(FONTS.map((font) => document.fonts.load(font)));
    const timeout = new Promise((resolve) => window.setTimeout(resolve, LONGEST_WAIT));

    return Promise.race([fonts, timeout]).catch(() => undefined);
}
