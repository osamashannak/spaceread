import {useEffect, useRef, useState} from "react";

const DURATION = 700;

/** Counts from the last value to the new one. */
export default function AnimatedNumber({value, from = value, decimals = 0}: {value: number; from?: number; decimals?: number}) {
    const [shown, setShown] = useState(from);
    const current = useRef(from);

    useEffect(() => {
        const start = current.current;
        const show = (next: number) => {
            current.current = next;
            setShown(next);
        };
        if (start === value || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
            show(value);
            return;
        }
        const startedAt = performance.now();
        let frame = requestAnimationFrame(function tick(now) {
            const progress = Math.min(1, Math.max(0, now - startedAt) / DURATION);
            show(progress === 1 ? value : start + (value - start) * (1 - (1 - progress) ** 3));
            if (progress < 1) {
                frame = requestAnimationFrame(tick);
            }
        });
        return () => cancelAnimationFrame(frame);
    }, [value]);

    return <>{shown.toLocaleString("en", {minimumFractionDigits: decimals, maximumFractionDigits: decimals})}</>;
}
