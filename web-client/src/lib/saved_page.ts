// Lets a refresh redraw what was already on the screen, instead of starting from an empty page. The fresh
// data still loads right after, and then only what is different changes.
//
// Kept in this tab only, for the page being left, and gone once the tab is closed.
const STORAGE_KEY = "saved-page";

type Parts = Record<string, unknown>;

const readers = new Map<string, () => unknown>();
const saved = readSaved();

// The router gives every visit its own key, and a refresh keeps it (see scroll_memory.ts, which has to run
// first). So a page opened from a link never starts with an old copy.
function visitKey(): string | undefined {
    return window.history.state?.key;
}

function readSaved(): Parts {
    try {
        const {key, parts} = JSON.parse(sessionStorage.getItem(STORAGE_KEY) ?? "{}");
        return key && key === visitKey() ? parts : {};
    } catch {
        return {};
    }
}

// What `name` was when this same page was left. Undefined on a first visit.
export function savedPart<T>(name: string) {
    return saved[name] as T | undefined;
}

// Calls `read` when the page is left. Returns a function that stops it.
export function savePart(name: string, read: () => unknown) {
    readers.set(name, read);
    return () => {
        if (readers.get(name) === read) readers.delete(name);
    };
}

window.addEventListener("pagehide", () => {
    try {
        const parts = Object.fromEntries([...readers].map(([name, read]) => [name, read()]));
        sessionStorage.setItem(STORAGE_KEY, JSON.stringify({key: visitKey(), parts}));
    } catch {
        // Too big, or storage is blocked. An older copy would be wrong, so the next page loads the normal way.
        try {
            sessionStorage.removeItem(STORAGE_KEY);
        } catch {
            // Nothing was saved then either.
        }
    }
});
