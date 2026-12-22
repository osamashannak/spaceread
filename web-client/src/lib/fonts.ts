// The page waits this long for its font before settling for the device's own.
const LONGEST_WAIT = 1500;

// Drawing text first and swapping the font a moment later makes every line on the page change size.
// The files are preloaded in index.html, so they are normally here before the code is.
export function fontsReady() {
    if (!document.fonts?.load) return Promise.resolve();

    const fonts = Promise.all([400, 500, 600, 700].map((weight) => document.fonts.load(`${weight} 16px Montserrat`)));
    const timeout = new Promise((resolve) => window.setTimeout(resolve, LONGEST_WAIT));

    return Promise.race([fonts, timeout]).catch(() => undefined);
}
