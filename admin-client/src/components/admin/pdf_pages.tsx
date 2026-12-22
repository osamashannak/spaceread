import {useEffect, useRef, useState} from "react";
import {type PDFDocumentProxy, PDFWorker, getDocument} from "pdfjs-dist";
// Inlined because the site's assets are on another origin, which can't start workers.
import PdfWorker from "pdfjs-dist/build/pdf.worker.min.mjs?worker&inline";
import styles from "./pdf_pages.module.scss";

const worker = new PDFWorker({port: new PdfWorker() as never});

type PdfPagesProps = {
    load: () => Promise<ArrayBuffer>;
    zoom: number;
    onError: (error: unknown) => void;
    onReady: (pageCount: number) => void;
};

/**
 * Draws a PDF as plain images. Scripts, links and forms in the file never run.
 * Render it with a key per file; it loads once.
 */
export default function PdfPages({load, zoom, onError, onReady}: PdfPagesProps) {
    const rootRef = useRef<HTMLDivElement>(null);
    const callbacks = useRef({load, onError, onReady});
    const [pdf, setPdf] = useState<PDFDocumentProxy | null>(null);
    const [ratio, setRatio] = useState(1.4);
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
                const {width: pageWidth, height} = (await loaded.getPage(1)).getViewport({scale: 1});
                if (cancelled) return;
                setRatio(height / pageWidth);
                setPdf(loaded);
                callbacks.current.onReady(loaded.numPages);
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

    const pageWidth = Math.round(Math.min(width, 1000) * zoom);
    return (
        <div className={styles.pages} ref={rootRef}>
            {pdf && pageWidth > 0 && Array.from({length: pdf.numPages}, (_, index) => (
                <PdfPage key={index} defaultRatio={ratio} number={index + 1} pdf={pdf} width={pageWidth}/>
            ))}
        </div>
    );
}

function PdfPage({pdf, number, width, defaultRatio}: { pdf: PDFDocumentProxy; number: number; width: number; defaultRatio: number }) {
    const pageRef = useRef<HTMLDivElement>(null);
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const [near, setNear] = useState(false);
    const [ratio, setRatio] = useState(defaultRatio);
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
                setRatio(base.height / base.width);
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
        <div className={styles.page} ref={pageRef} style={{width, height: Math.round(width * ratio)}}>
            <canvas aria-label={`Page ${number} of ${pdf.numPages}`} ref={canvasRef} role="img"/>
            {failed && <span className={styles.failed} role="alert">Page {number} could not be shown. Press O to open the file in a new tab.</span>}
            <span aria-hidden="true" className={styles.number}>{number} / {pdf.numPages}</span>
        </div>
    );
}
