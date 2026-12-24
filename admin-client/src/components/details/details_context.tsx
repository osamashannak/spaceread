import {type ComponentPropsWithoutRef, type ReactNode, createContext, useCallback, useContext, useMemo} from "react";
import {useLocation, useNavigate} from "react-router-dom";
import styles from "./details_link.module.scss";
import {cn} from "@/lib/utils";

const types = ["review", "reply", "file", "professor", "session", "user", "ip"] as const;
export type DetailsType = typeof types[number];
export type DetailsTarget = { type: DetailsType; id: string };

type Details = {
    current: DetailsTarget | null;
    /** Whether something else was open in the panel before this. */
    canGoBack: boolean;
    open: (type: DetailsType, id: string) => void;
    back: () => void;
    close: () => void;
};

const DetailsContext = createContext<Details | null>(null);

export function useDetails() {
    const details = useContext(DetailsContext);
    if (!details) throw new Error("useDetails must be used inside DetailsProvider");
    return details;
}

/** What is open in the side panel. It is kept in the address, so it can be linked to and reloaded. */
export function DetailsProvider({children}: { children: ReactNode }) {
    const location = useLocation();
    const navigate = useNavigate();
    const param = new URLSearchParams(location.search).get("open") ?? "";
    const depth = Number((location.state as { detailsDepth?: number } | null)?.detailsDepth ?? 0);

    const go = useCallback((value: string | null, detailsDepth: number, replace = false) => {
        const params = new URLSearchParams(window.location.search);
        if (value) params.set("open", value); else params.delete("open");
        const search = params.toString();
        navigate({pathname: window.location.pathname, search: search && `?${search}`}, {replace, state: {detailsDepth}});
    }, [navigate]);

    const value = useMemo<Details>(() => {
        const current = parseTarget(param);
        return {
            current,
            canGoBack: depth > 1,
            open: (type, id) => {
                if (current?.type === type && current.id === id) return;
                go(`${type}:${id}`, current ? depth + 1 : 1);
            },
            back: () => navigate(-1),
            close: () => go(null, 0),
        };
    }, [depth, go, navigate, param]);

    return <DetailsContext.Provider value={value}>{children}</DetailsContext.Provider>;
}

function parseTarget(value: string): DetailsTarget | null {
    // IPv6 addresses contain colons too, so only the first one separates.
    const separator = value.indexOf(":");
    const type = value.slice(0, separator) as DetailsType;
    const id = value.slice(separator + 1);
    return separator > 0 && id && types.includes(type) ? {type, id} : null;
}

/** Text that opens something in the side panel. */
export function DetailsLink({type, id, className, ...props}: { type: DetailsType; id: string } & Omit<ComponentPropsWithoutRef<"button">, "type" | "id">) {
    const {open} = useDetails();
    return <button {...props} className={cn(styles.link, className)} type="button" onClick={() => open(type, id)}/>;
}
