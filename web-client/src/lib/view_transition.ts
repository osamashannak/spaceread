// The heading of a professor or course page carries this name (see .glidingHeading in global.scss).
// Giving the tapped item the same name makes the browser glide one into the other.
const HEADING_NAME = "page-heading";

// What the next page shows as its heading while its own data is still loading.
export interface HeadingState {
    heading?: string;
}

export function headingFromState(state: unknown) {
    const heading = (state as HeadingState | null)?.heading;
    return typeof heading === "string" ? heading : undefined;
}

// Call just before navigating. Browsers without view transitions ignore all of this.
export function glideFrom(element: HTMLElement | null | undefined) {
    if (!element) return;

    // Two elements sharing a name cancels the whole transition, so the current heading gives its name up.
    document.querySelectorAll<HTMLElement>(".gliding-heading").forEach((heading) => {
        heading.style.setProperty("view-transition-name", "none");
    });
    element.style.setProperty("view-transition-name", HEADING_NAME);
}

// Swiping back on a phone already animates the page. Without this, ours would play a second time on top.
export function skipTransitionsAfterSwipe() {
    window.addEventListener("popstate", (event) => {
        const swiped = (event as PopStateEvent & {hasUAVisualTransition?: boolean}).hasUAVisualTransition;
        document.documentElement.toggleAttribute("data-swiped-back", Boolean(swiped));
    }, {capture: true});
}
