import {useEffect, useRef} from "react";
import {isControl, isCovered, isTyping} from "@/components/ui/dialog";

/**
 * Shortcuts for a page where one thing at a time is decided. The handler returns
 * whether the key did something.
 */
export function useQueueKeys(onKey: (key: string, event: KeyboardEvent) => boolean) {
    const latest = useRef(onKey);
    latest.current = onKey;
    useEffect(() => {
        function onKeyDown(event: KeyboardEvent) {
            if (event.ctrlKey || event.metaKey || event.altKey || isTyping(event.target) || isCovered()) return;
            // Let a focused button or link handle its own keys.
            if ((event.key === "Enter" || event.key === " ") && isControl(event.target)) return;
            const key = event.key.length === 1 ? event.key.toLowerCase() : event.key;
            if (latest.current(key, event)) event.preventDefault();
        }
        window.addEventListener("keydown", onKeyDown);
        return () => window.removeEventListener("keydown", onKeyDown);
    }, []);
}

/** Scrolls a part of the page that doesn't have the focus. Returns whether the key was used. */
export function scrollWithKey(container: HTMLElement | null, event: KeyboardEvent) {
    if (!container) return false;
    const screen = container.clientHeight * 0.9;
    // Smooth scrolling can't keep up with a held key.
    const smooth = !event.repeat && !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const behavior: ScrollBehavior = smooth ? "smooth" : "instant";
    const scroll = (top: number, left = 0) => container.scrollBy({top, left, behavior});
    const jump = (top: number) => {
        container.scrollTo({top, behavior: "instant"});
        // A smooth scroll that was still running moves the page once more.
        requestAnimationFrame(() => container.scrollTo({top, behavior: "instant"}));
    };
    switch (event.key) {
    case "ArrowDown": scroll(120); break;
    case "ArrowUp": scroll(-120); break;
    case "ArrowRight": scroll(0, 120); break;
    case "ArrowLeft": scroll(0, -120); break;
    case "PageDown": scroll(screen); break;
    case "PageUp": scroll(-screen); break;
    case " ": scroll(event.shiftKey ? -screen : screen); break;
    case "Home": jump(0); break;
    case "End": jump(container.scrollHeight); break;
    default: return false;
    }
    return true;
}
