import {type Dispatch, type SetStateAction, useCallback, useEffect, useRef, useState} from "react";
import {errorMessage} from "@/lib/format";

/** Loads one thing for the details panel. */
export function useLoaded<T>(load: (signal: AbortSignal) => Promise<T>): { data: T | null; setData: Dispatch<SetStateAction<T | null>>; error: string; reload: () => void } {
    const [data, setData] = useState<T | null>(null);
    const [error, setError] = useState("");
    const [version, setVersion] = useState(0);
    const latest = useRef(load);
    latest.current = load;

    useEffect(() => {
        const controller = new AbortController();
        setError("");
        latest.current(controller.signal)
            .then(result => !controller.signal.aborted && setData(result))
            .catch((err: unknown) => {
                if (!controller.signal.aborted) setError(errorMessage(err, "This could not be loaded."));
            });
        return () => controller.abort();
    }, [version]);

    return {data, setData, error, reload: useCallback(() => setVersion(current => current + 1), [])};
}
