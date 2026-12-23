import {useState} from "react";

// As long as the way out in sheet.module.scss.
const CLOSE_TIME = 200;

/** Lets a sheet play its way out before it's removed. */
export function useClosing(onClosed: () => void) {
    const [closing, setClosing] = useState(false);
    const close = () => {
        // A second tap would close whatever is opened next.
        if (!closing) {
            setClosing(true);
            setTimeout(() => {
                setClosing(false);
                onClosed();
            }, CLOSE_TIME);
        }
    };
    return {closing, close};
}
