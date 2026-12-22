import {useLayoutEffect, useMemo} from "react";
import {useLocation} from "react-router-dom";

// Remembers how far down each visited page was, so a refresh can keep the reader's place.
//
// The router already scrolls back by itself, but it does so once, before the data has arrived. If the page
// is still short at that moment the reader ends up near the top. So pages ask here how tall they were,
// and show enough placeholders to make room.
const STORAGE_KEY = "scroll-memory";

const positions: Record<string, number> = (() => {
    try {
        return JSON.parse(sessionStorage.getItem(STORAGE_KEY) ?? "{}") ?? {};
    } catch {
        return {};
    }
})();
let currentKey = "";

// Every page opened from outside the site would otherwise share the key "default", and open scrolled down to
// wherever the previous one was left. A refresh keeps the key. Must run before the router is created.
try {
    if (!window.history.state?.key) {
        const key = Math.random().toString(36).slice(2, 10);
        window.history.replaceState({...window.history.state, key}, "");
    }
} catch {
    // Only costs the reader their place.
}

window.addEventListener("scroll", () => {
    if (currentKey) positions[currentKey] = Math.round(window.scrollY);
}, {passive: true});

window.addEventListener("pagehide", () => {
    try {
        sessionStorage.setItem(STORAGE_KEY, JSON.stringify(positions));
    } catch {
        // Private browsing can refuse storage.
    }
});

// Used once, around every page.
export function useScrollMemory() {
    const {key} = useLocation();

    useLayoutEffect(() => {
        // The router scrolls back one frame late, so the top of the page would flash by first.
        const scrolled = positions[key];
        if (!currentKey && scrolled) window.scrollTo(0, scrolled);

        currentKey = key;
    }, [key]);
}

// How many rows of at least `rowHeight` pixels a page needs for the reader's place to exist. 0 when they start at the top.
export function useRowsToKeepPlace(rowHeight: number) {
    const {key} = useLocation();

    return useMemo(() => {
        const scrolled = positions[key] ?? 0;
        return scrolled > 0 ? Math.ceil((scrolled + window.innerHeight) / rowHeight) : 0;
    }, [key, rowHeight]);
}
