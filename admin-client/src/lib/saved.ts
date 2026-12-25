// "tab" lasts for refreshes, until the tab is closed. "device" lasts until it's cleared.
const places = {tab: () => window.sessionStorage, device: () => window.localStorage};

/** What was saved here before, or null. */
export function readSaved<T>(place: keyof typeof places, key: string): T | null {
    try {
        return JSON.parse(places[place]().getItem(key) ?? "null") as T | null;
    } catch {
        return null;
    }
}

/** Saves something, or clears it when it is null. Storage can be blocked, and then nothing is remembered. */
export function save(place: keyof typeof places, key: string, value: unknown) {
    try {
        if (value === null) places[place]().removeItem(key);
        else places[place]().setItem(key, JSON.stringify(value));
    } catch {
        // See above.
    }
}
