import {useEffect, useRef, useState} from "react";
import {type PDFDocumentProxy, PDFWorker, getDocument} from "pdfjs-dist";
// Inlined because the site's assets are on another origin, which can't start workers.
import PdfWorker from "pdfjs-dist/build/pdf.worker.min.mjs?worker&inline";
import styles from "./pdf_pages.module.scss";

const worker = new PDFWorker({port: new PdfWorker() as never});

const overviewPageWidth = 180;

/** Something in the file that isn't drawn on its pages. */
export type PdfNote = { kind: "comment" | "link"; page: number; text: string };

type PdfPagesProps = {
    load: () => Promise<ArrayBuffer>;
    zoom: number;
    /** Shows small versions of all pages, with one of them selected. */
    overview: boolean;
    selectedPage: number;
    onOpenPage: (page: number) => void;
    onNotes: (notes: PdfNote[]) => void;
    onError: (error: unknown) => void;
    onReady: (pageCount: number) => void;
};

/**
 * Draws a PDF as plain images. Scripts, links and forms in the file never run.
 * Render it with a key per file; it loads once.
 */
export default function PdfPages({load, zoom, overview, selectedPage, onOpenPage, onNotes, onError, onReady}: PdfPagesProps) {
    const rootRef = useRef<HTMLDivElement>(null);
    const callbacks = useRef({load, onNotes, onError, onReady});
    const [pdf, setPdf] = useState<PDFDocumentProxy | null>(null);
    const [ratios, setRatios] = useState<number[]>([]);
    const [width, setWidth] = useState(0);

    useEffect(() => {
        let cancelled = false;
        let task: ReturnType<typeof getDocument> | undefined;
        void (async () => {
            try {
                const data = await callbacks.current.load();
                if (cancelled) return;
                task = getDocument({data, worker, isEvalSupported: false, enableXfa: false});
                const loaded = await task.promise;
                // Knowing every page's shape first keeps pages from moving as they are drawn.
                const shapes = await Promise.all(Array.from({length: loaded.numPages}, (_, index) => pageRatio(loaded, index + 1)));
                if (cancelled) return;
                setRatios(shapes);
                setPdf(loaded);
                callbacks.current.onReady(loaded.numPages);
                const notes = await readNotes(loaded, () => cancelled).catch(() => []);
                if (!cancelled) callbacks.current.onNotes(notes);
            } catch (error) {
                if (!cancelled) callbacks.current.onError(error);
            }
        })();
        return () => {
            cancelled = true;
            void task?.destroy();
        };
    }, []);

    useEffect(() => {
        const root = rootRef.current;
        if (!root) return;
        const observer = new ResizeObserver(([entry]) => setWidth(Math.floor(entry.contentRect.width)));
        observer.observe(root);
        return () => observer.disconnect();
    }, []);

    const pageWidth = overview ? overviewPageWidth : Math.round(Math.min(width, 1000) * zoom);
    return (
        <div className={overview ? styles.overview : styles.pages} ref={rootRef}>
            {pdf && pageWidth > 0 && Array.from({length: pdf.numPages}, (_, index) => (
                <PdfPage
                    key={index}
                    number={index + 1}
                    pdf={pdf}
                    ratio={ratios[index]}
                    selected={overview && selectedPage === index + 1}
                    width={pageWidth}
                    onOpen={overview ? onOpenPage : undefined}
                />
            ))}
        </div>
    );
}

async function pageRatio(pdf: PDFDocumentProxy, number: number) {
    try {
        const {width, height} = (await pdf.getPage(number)).getViewport({scale: 1});
        return height / width;
    } catch {
        return 1.4; // The page itself will say that it can't be shown.
    }
}

/** Lists comments, and the first link to each website. */
async function readNotes(pdf: PDFDocumentProxy, cancelled: () => boolean) {
    const notes: PdfNote[] = [];
    const sites = new Set<string>();
    for (let number = 1; number <= pdf.numPages && !cancelled(); number++) {
        const page = await pdf.getPage(number);
        for (const annotation of await page.getAnnotations()) {
            const url: unknown = annotation.unsafeUrl ?? annotation.url;
            if (typeof url === "string" && url) {
                const site = siteName(url);
                if (!sites.has(site)) notes.push({kind: "link", page: number, text: url});
                sites.add(site);
            } else if (!["Link", "Popup", "Widget", "FreeText"].includes(annotation.subtype)) {
                const text = String(annotation.contentsObj?.str ?? "").trim();
                if (text) notes.push({kind: "comment", page: number, text});
            }
        }
    }
    return notes;
}

function siteName(url: string) {
    try {
        return new URL(url).host || url;
    } catch {
        return url;
    }
}

function PdfPage({pdf, number, width, ratio, selected, onOpen}: {
    pdf: PDFDocumentProxy;
    number: number;
    width: number;
    ratio: number;
    selected: boolean;
    onOpen?: (page: number) => void;
}) {
    const pageRef = useRef<HTMLDivElement>(null);
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const [near, setNear] = useState(false);
    const [failed, setFailed] = useState(false);

    // Long files only keep the pages around the visible one in memory.
    useEffect(() => {
        const element = pageRef.current;
        if (!element) return;
        const observer = new IntersectionObserver(([entry]) => setNear(entry.isIntersecting), {
            root: element.closest("[data-scroll-root]"),
            rootMargin: "150% 0px",
        });
        observer.observe(element);
        return () => observer.disconnect();
    }, []);

    useEffect(() => {
        const canvas = canvasRef.current;
        if (!near || !canvas) return;
        let cancelled = false;
        let render: { promise: Promise<void>; cancel: () => void } | undefined;
        void (async () => {
            try {
                const page = await pdf.getPage(number);
                if (cancelled) return;
                const base = page.getViewport({scale: 1});
                const density = Math.min(window.devicePixelRatio || 1, 2);
                const viewport = page.getViewport({scale: width / base.width * density});
                canvas.width = Math.floor(viewport.width);
                canvas.height = Math.floor(viewport.height);
                const canvasContext = canvas.getContext("2d");
                if (!canvasContext) throw new Error("Canvas is unavailable");
                render = page.render({canvasContext, viewport});
                await render.promise;
                if (!cancelled) setFailed(false);
            } catch {
                if (!cancelled) setFailed(true);
            }
        })();
        return () => {
            cancelled = true;
            render?.cancel();
            canvas.width = 0;
            canvas.height = 0;
        };
    }, [near, number, pdf, width]);

    return (
        <div
            aria-current={selected || undefined}
            className={styles.page}
            data-page={number}
            ref={pageRef}
            style={{width, height: Math.round(width * ratio)}}
            onClick={onOpen && (() => onOpen(number))}
        >
            <canvas aria-label={`Page ${number} of ${pdf.numPages}`} ref={canvasRef} role="img"/>
            {failed && <span className={styles.failed} role="alert">Page {number} could not be shown.</span>}
            <span aria-hidden="true" className={styles.number}>{number} / {pdf.numPages}</span>
        </div>
    );
}
