import {useSyncExternalStore} from "react";

type Theme = "light" | "dark";
// "auto" follows the phone or computer's own light/dark setting.
type ThemeChoice = "auto" | Theme;

// Kept the same as the public site's lib/theme.ts. index.html reads the same key and sets
// the same attribute before the page first paints.
const STORAGE_KEY = "theme";
const DARK_QUERY = "(prefers-color-scheme: dark)";
const THEME_COLORS = {light: "#ffffff", dark: "#1f262e"};

const listeners = new Set<() => void>();
let choice = readChoice();

function readChoice(): ThemeChoice {
    try {
        const saved = localStorage.getItem(STORAGE_KEY);
        return saved === "light" || saved === "dark" ? saved : "auto";
    } catch {
        return "auto";
    }
}

function deviceTheme(): Theme {
    return window.matchMedia(DARK_QUERY).matches ? "dark" : "light";
}

function currentTheme(): Theme {
    return choice === "auto" ? deviceTheme() : choice;
}

function applyTheme() {
    const theme = currentTheme();

    document.documentElement.dataset.theme = theme;
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", THEME_COLORS[theme]);
    listeners.forEach(listener => listener());
}

// Switching back to what the device uses anyway returns to following the device.
export function toggleTheme() {
    const next: Theme = currentTheme() === "dark" ? "light" : "dark";
    choice = next === deviceTheme() ? "auto" : next;

    try {
        if (choice === "auto") {
            localStorage.removeItem(STORAGE_KEY);
        } else {
            localStorage.setItem(STORAGE_KEY, choice);
        }
    } catch {
        // Storage can be blocked; the choice then lasts until the page is closed.
    }

    applyTheme();
}

// Call once at start-up: follows the device while on "auto", and changes made in another tab.
export function startTheme() {
    applyTheme();

    const query = window.matchMedia(DARK_QUERY);
    // Safari before 14 only has addListener.
    if (query.addEventListener) {
        query.addEventListener("change", applyTheme);
    } else {
        query.addListener(applyTheme);
    }

    window.addEventListener("storage", event => {
        if (event.key !== STORAGE_KEY && event.key !== null) return;

        choice = readChoice();
        applyTheme();
    });
}

function subscribe(listener: () => void) {
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
}

export function useTheme() {
    return useSyncExternalStore(subscribe, currentTheme);
}
