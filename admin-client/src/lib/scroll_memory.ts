import {readSaved, save} from "@/lib/saved";

// Keeps the reader's place when the page is refreshed. The browser only does that for pages
// that scroll as a whole, and here only the part next to the sidebar does.
type Place = { url: string; top: number };

const storageKey = "admin-scroll";
const currentUrl = () => window.location.pathname + window.location.search;
const place = opensAgain() ? readSaved<Place>("tab", storageKey) : null;

function opensAgain() {
    const [navigation] = performance.getEntriesByType("navigation") as PerformanceNavigationTiming[];
    return navigation !== undefined && navigation.type !== "navigate";
}

/** How far down this page was before the refresh. 0 for any other page. */
export function keptScroll() {
    return place?.url === currentUrl() ? place.top : 0;
}

export function keepScroll(top: number) {
    save("tab", storageKey, {url: currentUrl(), top: Math.round(top)} satisfies Place);
}
