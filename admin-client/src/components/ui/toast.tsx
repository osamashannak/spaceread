import {type ReactNode, createContext, useCallback, useContext, useEffect, useMemo, useState} from "react";
import {createPortal} from "react-dom";
import {X} from "lucide-react";
import styles from "./toast.module.scss";

type Toast = { id: number; message: string; undo?: () => void };
type ShowToast = (message: string, undo?: () => void) => void;

const ToastContext = createContext<ShowToast>(() => undefined);
let nextId = 1;

/** A short message at the bottom of the screen, with an optional Undo button. */
export function useToast() {
    return useContext(ToastContext);
}

export function ToastProvider({children}: { children: ReactNode }) {
    const [toast, setToast] = useState<Toast | null>(null);
    const show = useCallback<ShowToast>((message, undo) => setToast({id: nextId++, message, undo}), []);

    useEffect(() => {
        if (!toast) return;
        const timer = window.setTimeout(() => setToast(null), toast.undo ? 10_000 : 5_000);
        return () => window.clearTimeout(timer);
    }, [toast]);

    const view = useMemo(() => toast && (
        <div className={styles.toast} key={toast.id} role="status">
            <span>{toast.message}</span>
            {toast.undo ? (
                <button type="button" onClick={() => {
                    setToast(null);
                    toast.undo?.();
                }}>Undo</button>
            ) : (
                <button aria-label="Close" type="button" onClick={() => setToast(null)}><X size={16}/></button>
            )}
        </div>
    ), [toast]);

    return (
        <ToastContext.Provider value={show}>
            {children}
            {view && createPortal(view, document.body)}
        </ToastContext.Provider>
    );
}
