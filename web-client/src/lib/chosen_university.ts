import {useSyncExternalStore} from "react";
import {universities} from "./universities.ts";

const STORAGE_KEY = "selectedUniversity";
const listeners = new Set<() => void>();

export function chooseUniversity(name: string) {
    localStorage.setItem(STORAGE_KEY, name);
    listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void) {
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
}

// The university picked on the professor search page. UAEU until then, since most readers are from there.
export function useChosenUniversity() {
    const name = useSyncExternalStore(subscribe, () => localStorage.getItem(STORAGE_KEY));
    return universities.find((university) => university.name === name) ?? universities[0];
}
