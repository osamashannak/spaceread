import {useEffect, type RefObject} from "react";

export const supportsDialog = typeof HTMLDialogElement !== "undefined" && typeof HTMLDialogElement.prototype.showModal === "function";

function hasFocusOutline(element: HTMLElement) {
    try {
        return element.matches(":focus-visible");
    } catch {
        // Browsers too old to know it.
        return false;
    }
}

// Opens a preview as soon as it's in the page, and goes back to what opened it once it's gone.
//
// Phones draw an outline around whatever a script moves the focus to, as if a keyboard had been used. So the focus
// goes to the preview itself, which has no outline, and whatever opened it only gets one back if it had one.
export function usePreviewDialog(dialogRef: RefObject<HTMLDialogElement | null>) {
    useEffect(() => {
        const dialog = dialogRef.current;
        const active = document.activeElement;
        const trigger = active instanceof HTMLElement && active !== document.body ? active : null;
        const hadOutline = trigger !== null && hasFocusOutline(trigger);

        if (supportsDialog) dialog?.showModal();
        else dialog?.setAttribute("open", "");
        dialog?.focus();

        return () => {
            // Before closing, which already moves the focus back in most browsers.
            if (trigger && !hadOutline) {
                trigger.style.outline = "none";
                trigger.addEventListener("blur", () => {
                    trigger.style.outline = "";
                }, {once: true});
            }
            if (supportsDialog) dialog?.close();
            if (trigger?.isConnected) trigger.focus();
        };
    }, [dialogRef]);
}
