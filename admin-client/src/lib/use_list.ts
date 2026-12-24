import {useCallback, useEffect, useRef, useState} from "react";
import {errorMessage} from "@/lib/format";

export type ListPage<T> = { items: T[]; hasMore: boolean; total?: number };

/**
 * Loads a list a page at a time. It starts again when key changes, which should
 * hold everything the request depends on.
 */
export function useList<T>(key: string, fetchPage: (offset: number, signal: AbortSignal) => Promise<ListPage<T>>, idOf: (item: T) => string) {
    const [items, setItems] = useState<T[]>([]);
    const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
    const [error, setError] = useState("");
    const [hasMore, setHasMore] = useState(false);
    const [total, setTotal] = useState<number>();
    const [loadingMore, setLoadingMore] = useState(false);
    const [version, setVersion] = useState(0);
    // How many the server has returned, whatever happened to the list since.
    const offset = useRef(0);
    const controller = useRef<AbortController | null>(null);
    const latest = useRef({fetchPage, idOf});
    latest.current = {fetchPage, idOf};

    useEffect(() => {
        const request = new AbortController();
        controller.current = request;
        setStatus("loading");
        setError("");
        setItems([]);
        setHasMore(false);
        setLoadingMore(false);
        latest.current.fetchPage(0, request.signal)
            .then(page => {
                if (request.signal.aborted) return;
                offset.current = page.items.length;
                setItems(page.items);
                setHasMore(page.hasMore);
                setTotal(page.total);
                setStatus("ready");
            })
            .catch((err: unknown) => {
                if (request.signal.aborted) return;
                setError(errorMessage(err, "Check your connection and try again."));
                setStatus("error");
            });
        return () => request.abort();
    }, [key, version]);

    const loadMore = useCallback(() => {
        const request = controller.current;
        if (!request) return;
        setLoadingMore(true);
        setError("");
        latest.current.fetchPage(offset.current, request.signal)
            .then(page => {
                if (request.signal.aborted) return;
                offset.current += page.items.length;
                // Something new at the top moves the rest down, so a page can repeat what is already here.
                setItems(current => {
                    const seen = new Set(current.map(latest.current.idOf));
                    return [...current, ...page.items.filter(item => !seen.has(latest.current.idOf(item)))];
                });
                setHasMore(page.hasMore);
            })
            .catch((err: unknown) => {
                if (!request.signal.aborted) setError(errorMessage(err, "The rest could not be loaded."));
            })
            .finally(() => {
                if (!request.signal.aborted) setLoadingMore(false);
            });
    }, []);

    /** Takes out things that have left the server's list too. */
    const remove = useCallback((ids: string[]) => {
        offset.current = Math.max(offset.current - ids.length, 0);
        setItems(current => current.filter(item => !ids.includes(latest.current.idOf(item))));
    }, []);

    const reload = useCallback(() => setVersion(current => current + 1), []);
    return {items, setItems, status, error, hasMore, total, loadMore, loadingMore, remove, reload};
}
