import {useLayoutEffect, useRef, useState} from "react";

const FADE_MS = 300;
// Each item starts a little after the one above it.
const STEP_MS = 45;
// The rest are below the screen.
const FADED_ITEMS = 8;

// For a list that is filtered or sorted in place. Every change fades the items in, because a new order can
// start with the same items as the old one and would otherwise look like nothing happened. Items only fade
// and never move.
export function useListRefresh() {
    const listRef = useRef<HTMLDivElement>(null);
    const [refreshes, setRefreshes] = useState(0);

    // Call together with the change itself.
    function refresh() {
        setRefreshes((count) => count + 1);
    }

    useLayoutEffect(() => {
        if (refreshes === 0) return;

        [...listRef.current?.children ?? []].slice(0, FADED_ITEMS).forEach((item, index) => {
            item.animate?.([{opacity: 0}, {opacity: 1}], {
                duration: FADE_MS, delay: index * STEP_MS, easing: "ease-out", fill: "backwards"
            });
        });
    }, [refreshes]);

    return {listRef, refresh};
}
