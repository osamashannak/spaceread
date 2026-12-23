const PATHS = {
    check: "M5 12.5l4.5 4.5L19 7.5",
    chevron: "M9 5.5l6.5 6.5L9 18.5",
    close: "M6.5 6.5l11 11M17.5 6.5l-11 11",
    down: "M5.5 9l6.5 6.5L18.5 9",
    minus: "M5.5 12h13",
    pencil: "M5 19l1-4L16.5 4.5l3 3L9 18z",
    plus: "M12 5.5v13M5.5 12h13",
    search: "M10.5 4a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13zM15.5 15.5L20 20",
};

/** A line icon in the color of the text around it. Only decoration, so what it's in needs a name. */
export default function Icon({name, size = 18}: {name: keyof typeof PATHS; size?: number}) {
    return (
        <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth={3} strokeLinecap="round" strokeLinejoin="round"
             aria-hidden="true">
            <path d={PATHS[name]}/>
        </svg>
    );
}
