import {type KeyboardEvent, useCallback, useEffect, useRef, useState} from "react";
import {Button} from "@/components/ui/button";
import {Key} from "@/components/ui/key";
import type {AdminReason} from "@/lib/admin_api";
import {cn} from "@/lib/utils";
import styles from "./reason_picker.module.scss";

/** Choosing a reason is also the final click, so there is no extra "confirm" step. */
export function ReasonPicker({title, hint, reasons, selected, busy, onPick, onCancel}: {
    title: string;
    hint?: string;
    reasons: AdminReason[];
    selected?: number;
    busy: boolean;
    onPick: (code: string) => void;
    onCancel: () => void;
}) {
    return (
        <div aria-label={title} className={styles.reasons} role="group">
            <strong>{title}</strong>
            {hint && <span>{hint}</span>}
            {reasons.map((reason, index) => (
                <Button
                    aria-current={index === selected || undefined}
                    className={styles.reason}
                    disabled={busy}
                    key={reason.code}
                    type="button"
                    variant="outline"
                    onClick={() => onPick(reason.code)}
                >
                    {reason.label}{index < 9 && <Key>{index + 1}</Key>}
                </Button>
            ))}
            <Button className={styles.cancel} disabled={busy} size="sm" type="button" variant="ghost" onClick={onCancel}>Cancel <Key>Esc</Key></Button>
        </div>
    );
}

/** The same picker outside a queue, where it handles its own keys and takes the focus. */
export function InlineReasonPicker({className, ...props}: Omit<Parameters<typeof ReasonPicker>[0], "selected"> & { className?: string }) {
    const {reasons, busy, onPick, onCancel} = props;
    const ref = useRef<HTMLDivElement>(null);
    // The braces matter: newer browsers return a promise from scrollIntoView, and React
    // would try to run whatever an effect returns when the picker closes.
    useEffect(() => {
        ref.current?.focus({preventScroll: true});
        ref.current?.scrollIntoView({block: "nearest"});
    }, []);

    function onKeyDown(event: KeyboardEvent) {
        if (event.repeat || event.ctrlKey || event.metaKey || event.altKey) return;
        const reason = /^[1-9]$/.test(event.key) ? reasons[Number(event.key) - 1] : undefined;
        if (reason && !busy) onPick(reason.code);
        else if (event.key === "Escape") onCancel();
        else return;
        event.preventDefault();
        event.stopPropagation();
    }

    return <div className={cn(className)} ref={ref} style={{outline: "none"}} tabIndex={-1} onKeyDown={onKeyDown}><ReasonPicker {...props}/></div>;
}

/** Which reason is highlighted in a queue, and the keys that move and choose it. */
export function useReasonChoice(reasons: AdminReason[], onPick: (code: string) => void) {
    const [open, setOpen] = useState(false);
    const [selected, setSelected] = useState(0);

    const start = useCallback((suggested?: string) => {
        setSelected(Math.max(reasons.findIndex(reason => reason.code === suggested), 0));
        setOpen(true);
    }, [reasons]);
    const cancel = useCallback(() => setOpen(false), []);

    /** Returns whether the key did something. */
    const onKey = useCallback((key: string, repeat: boolean) => {
        if (key === "ArrowDown" || key === "ArrowUp") {
            const step = key === "ArrowDown" ? 1 : -1;
            setSelected(current => (current + step + reasons.length) % Math.max(reasons.length, 1));
            return true;
        }
        if (repeat) return false;
        const reason = key === "Enter" ? reasons[selected] : /^[1-9]$/.test(key) ? reasons[Number(key) - 1] : undefined;
        if (reason) onPick(reason.code);
        else if (key === "Escape") setOpen(false);
        else return false;
        return true;
    }, [onPick, reasons, selected]);

    return {open, selected, start, cancel, onKey};
}
