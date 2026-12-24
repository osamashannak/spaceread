import {type ReactNode, Suspense, lazy, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState} from "react";
import {Link} from "react-router-dom";
import type {PDFDocumentProxy} from "pdfjs-dist";
import {Check, Download, ExternalLink, FileText, LayoutGrid, LoaderCircle, RefreshCw, Search, SkipForward, Undo2, X} from "lucide-react";
import {canPreviewCourseFile, isOfficeFile, openCourseFile} from "@/components/admin/course_file_links";
import type {PdfNote} from "@/components/admin/pdf_pages";
import {PdfSearchBar, type PdfSearchResult, usePdfSearch} from "@/components/admin/pdf_search";
import {useAdminEntityDrawer} from "@/components/admin/entity_drawer";
import {Badge} from "@/components/ui/badge";
import {Button} from "@/components/ui/button";
import {
    type AdminCourseFileSummary,
    getAdminCourseFileContent,
    getAdminCourseFileLink,
    getAdminCourseFilePreview,
    listCourseFilesReadyForReview,
    reopenCourseFile,
    setCourseFileVisibility,
} from "@/lib/admin_api";
import {fileReportReasonLabel} from "@/lib/file_reports";
import styles from "./course_file_review.module.scss";

const PdfPages = lazy(() => import("@/components/admin/pdf_pages"));

type Decision = { file: AdminCourseFileSummary; action: "approve" | "reject" | "skip" };
type Note = { kind: string; page?: number; text?: string };
type Preview = { fileId: string; url?: string; error?: string };

const zoomSteps = [0.5, 0.75, 1, 1.25, 1.5, 2, 3];
const defaultZoom = 2;
// Larger files are only fetched once they are on screen.
const maxPrefetchBytes = 20 * 1024 * 1024;

// The reasons that usually apply to files come first, so they get the low number keys.
const fileReasons = ["copyright_or_file_policy", "irrelevant_or_low_quality", "personal_or_sensitive_info", "spam"];

// Things a reviewer should look at. Kinds come from the server's filepreview
// package, the content check's categories and PdfNote.
const noteLabels: Record<string, string> = {
    "sexual": "Possible sexual content",
    "sexual/minors": "Possible sexual content about minors",
    "violence": "Possible violence",
    "violence/graphic": "Possible graphic violence",
    "self-harm": "Possible self-harm content",
    "self-harm/intent": "Possible self-harm content",
    "self-harm/instructions": "Possible self-harm instructions",
    "hate": "Possible hate speech",
    "hate/threatening": "Possible hateful threats",
    "harassment": "Possible insults or harassment",
    "harassment/threatening": "Possible threats",
    "illicit": "Possible advice on illegal activity",
    "illicit/violent": "Possible advice on violent crime",
    invisible_text: "Text you can't see on the page",
    tiny_text: "Text too small to read",
    hidden_text: "Hidden text",
    deleted_text: "Deleted text that is still in the file",
    comment: "Comment",
    speaker_notes: "Speaker notes",
    hidden_slide: "Hidden slide",
    hidden_sheet: "Hidden sheet",
    link: "Link",
};

const dateFormatter = new Intl.DateTimeFormat(undefined, {dateStyle: "medium"});

export function CourseFileReviewPage() {
    const [queue, setQueue] = useState<AdminCourseFileSummary[]>([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");
    const [busy, setBusy] = useState(false);
    const [choosingReason, setChoosingReason] = useState(false);
    const [history, setHistory] = useState<Decision[]>([]);
    const [reasonIndex, setReasonIndex] = useState(0);
    const [zoomStep, setZoomStep] = useState(defaultZoom);
    const [pdf, setPdf] = useState<PDFDocumentProxy | null>(null);
    const [overview, setOverview] = useState(false);
    const [selectedPage, setSelectedPage] = useState(1);
    const [pdfNotes, setPdfNotes] = useState<PdfNote[]>([]);
    const [noteIndex, setNoteIndex] = useState(-1);
    const handled = useRef(new Set<string>());
    const busyRef = useRef(false);
    const previewRef = useRef<HTMLDivElement>(null);
    const {reasons} = useAdminEntityDrawer();
    const pageCount = pdf?.numPages ?? 0;
    const search = usePdfSearch(pdf, useCallback(() => currentPage(previewRef.current), []));
    const {show: showSearch, close: closeSearch, step: stepSearch, open: searching} = search;

    const reasonOptions = useMemo(() => {
        const rank = (code: string) => {
            const index = fileReasons.indexOf(code);
            return index < 0 ? fileReasons.length : index;
        };
        return reasons
            .filter(reason => reason.active)
            .sort((a, b) => rank(a.code) - rank(b.code) || a.sort_order - b.sort_order);
    }, [reasons]);

    const loadQueue = useCallback(async (signal?: AbortSignal) => {
        setLoading(true);
        setError("");
        try {
            // Skipped files stay in the server's queue, so look past them.
            for (let offset = 0; ; offset += 50) {
                const {files} = await listCourseFilesReadyForReview(offset, signal);
                const next = groupCopies(files.filter(file => !handled.current.has(contentKey(file))));
                if (next.length > 0 || files.length === 0) {
                    setQueue(next);
                    break;
                }
            }
        } catch (err) {
            if (!signal?.aborted) setError(errorMessage(err, "Could not load files."));
        } finally {
            if (!signal?.aborted) setLoading(false);
        }
    }, []);

    useEffect(() => {
        const controller = new AbortController();
        void loadQueue(controller.signal);
        return () => controller.abort();
    }, [loadQueue]);

    const file = queue[0];
    const {preview, loadPdf} = usePreview(file, queue[1]);
    const skippedCount = history.filter(item => item.action === "skip").length;
    const decidedCount = history.length - skippedCount;

    const notes = useMemo<Note[]>(() => {
        const scan = file?.scan.preview;
        // A converted file's comments are already in the server's list.
        const fromPdf = scan?.converted ? pdfNotes.filter(note => note.kind !== "comment") : pdfNotes;
        const warnings = (file?.scan.check?.warnings ?? []).map(({category, page}) => ({kind: category, page}));
        return [...warnings, ...scan?.hidden ?? [], ...fromPdf];
    }, [file, pdfNotes]);

    const openOverview = useCallback(() => {
        setSelectedPage(currentPage(previewRef.current));
        setOverview(true);
    }, []);

    const openPage = useCallback((page: number) => {
        setSelectedPage(page);
        setOverview(false);
        scrollToPage(previewRef.current, page, "start");
    }, []);

    const openSearch = useCallback(() => {
        if (overview) openPage(selectedPage);
        showSearch();
    }, [openPage, overview, selectedPage, showSearch]);

    const nextMatch = useCallback((by: number) => {
        setOverview(false);
        stepSearch(by);
    }, [stepSearch]);

    const nextNote = useCallback(() => {
        if (notes.length === 0) return;
        const index = (noteIndex + 1) % notes.length;
        setNoteIndex(index);
        const page = notes[index].page;
        if (page) openPage(page);
    }, [noteIndex, notes, openPage]);

    // Pages change size when the overview opens or closes, so find the page again.
    useLayoutEffect(() => {
        scrollToPage(previewRef.current, selectedPage, overview ? "nearest" : "start");
    }, [overview, selectedPage]);

    const advance = useCallback((decision: Decision) => {
        handled.current.add(contentKey(decision.file));
        setHistory(current => [...current, decision]);
        setChoosingReason(false);
        setQueue(current => current.filter(item => item.id !== decision.file.id));
        if (queue.length <= 1) void loadQueue();
    }, [loadQueue, queue.length]);

    // One request at a time, so a held-down key can't decide on the next file.
    const run = useCallback(async (task: () => Promise<void>) => {
        if (busyRef.current) return;
        busyRef.current = true;
        setBusy(true);
        setError("");
        try {
            await task();
        } catch (err) {
            setError(errorMessage(err, "That didn't work. Please try again."));
        } finally {
            busyRef.current = false;
            setBusy(false);
        }
    }, []);

    const approve = useCallback(() => {
        if (!file) return;
        void run(async () => {
            await setCourseFileVisibility(file.id, {visible: true, include_copies: true});
            advance({file, action: "approve"});
        });
    }, [advance, file, run]);

    const reject = useCallback((reasonCode: string) => {
        if (!file) return;
        void run(async () => {
            await setCourseFileVisibility(file.id, {visible: false, reason_code: reasonCode, include_copies: true});
            advance({file, action: "reject"});
        });
    }, [advance, file, run]);

    const skip = useCallback(() => {
        if (file && !busyRef.current) advance({file, action: "skip"});
    }, [advance, file]);

    const startReject = useCallback(() => {
        setReasonIndex(0);
        setChoosingReason(true);
    }, []);

    const open = useCallback((mode: "preview" | "download") => {
        if (!file) return;
        setError("");
        openCourseFile(file.id, mode).catch(err => setError(errorMessage(err, "Could not open the file.")));
    }, [file]);

    const reviewSkipped = useCallback(() => {
        for (const item of history) {
            if (item.action === "skip") handled.current.delete(contentKey(item.file));
        }
        setHistory(current => current.filter(item => item.action !== "skip"));
        void loadQueue();
    }, [history, loadQueue]);

    const undo = useCallback(() => {
        const last = history[history.length - 1];
        if (!last) return;
        void run(async () => {
            if (last.action !== "skip") await reopenCourseFile(last.file.id, last.file.visible);
            handled.current.delete(contentKey(last.file));
            setChoosingReason(false);
            setHistory(current => current.slice(0, -1));
            setQueue(current => [last.file, ...current.filter(item => item.id !== last.file.id)]);
        });
    }, [history, run]);

    // Start each file at the top, and drop focus from the last clicked button so
    // Space or Enter can't press it again on the next file.
    useEffect(() => {
        previewRef.current?.scrollTo({top: 0, left: 0});
        setZoomStep(defaultZoom);
        setPdf(null);
        setOverview(false);
        setSelectedPage(1);
        setPdfNotes([]);
        setNoteIndex(-1);
        if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    }, [file?.id]);

    useEffect(() => {
        function onKeyDown(event: KeyboardEvent) {
            // The browser's own search can't read the pages, because they are images.
            if ((event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey && event.key.toLowerCase() === "f"
                && pdf && !document.querySelector("[role=dialog]")) {
                event.preventDefault();
                openSearch();
                return;
            }
            if (event.ctrlKey || event.metaKey || event.altKey || isTyping(event.target)) return;
            // Ignore keys while a details drawer covers the page.
            if (document.querySelector("[role=dialog]")) return;
            // Let a focused button or link handle its own keys.
            if ((event.key === "Enter" || event.key === " ") && isControl(event.target)) return;
            if (handleKey(event)) event.preventDefault();
        }

        /** Returns whether the key did something. */
        function handleKey(event: KeyboardEvent) {
            const key = event.key.length === 1 ? event.key.toLowerCase() : event.key;

            if (choosingReason) {
                if (key === "ArrowDown" || key === "ArrowUp") {
                    const step = key === "ArrowDown" ? 1 : -1;
                    setReasonIndex(current => (current + step + reasonOptions.length) % Math.max(reasonOptions.length, 1));
                    return true;
                }
                if (event.repeat) return false;
                if (key === "Escape") setChoosingReason(false);
                else if (key === "Enter" && reasonOptions[reasonIndex]) reject(reasonOptions[reasonIndex].code);
                else if (/^[1-9]$/.test(key) && reasonOptions[Number(key) - 1]) reject(reasonOptions[Number(key) - 1].code);
                else if (key === "z") undo();
                else return false;
                return true;
            }

            if (!file) {
                if (event.repeat || loading) return false;
                if (key === "z") undo();
                else if (key === "Enter" && skippedCount > 0) reviewSkipped();
                else if (key === "Enter") void loadQueue();
                else return false;
                return true;
            }

            if (key === "Escape" && searching) {
                closeSearch();
                return true;
            }

            if (overview) {
                const page = moveSelection(previewRef.current, selectedPage, key);
                if (page) {
                    setSelectedPage(page);
                    return true;
                }
                if (!event.repeat && (key === "Enter" || key === "v" || key === "Escape")) {
                    openPage(selectedPage);
                    return true;
                }
            }

            // Moving around the file repeats while a key is held; decisions don't.
            if (movePreview(previewRef.current, event)) return true;
            if (event.repeat) return false;
            if (key === "a") approve();
            else if (key === "r") startReject();
            else if (key === "s") skip();
            else if (key === "z") undo();
            else if (key === "v" && pageCount > 1) openOverview();
            else if (key === "f" && pdf) openSearch();
            else if (key === "n" && notes.length > 0) nextNote();
            else if (key === "d") open("download");
            else if (key === "o" && canPreviewCourseFile(file.type)) open("preview");
            else if (key === "+" || key === "=") setZoomStep(current => Math.min(current + 1, zoomSteps.length - 1));
            else if (key === "-") setZoomStep(current => Math.max(current - 1, 0));
            else if (key === "0") setZoomStep(defaultZoom);
            else return false;
            return true;
        }

        window.addEventListener("keydown", onKeyDown);
        return () => window.removeEventListener("keydown", onKeyDown);
    }, [approve, choosingReason, closeSearch, file, loadQueue, loading, nextNote, notes.length, open, openOverview, openPage, openSearch, overview, pageCount, pdf, reasonIndex, reasonOptions, reject, reviewSkipped, searching, selectedPage, skip, skippedCount, startReject, undo]);

    const undoButton = (
        <Button disabled={busy || history.length === 0} type="button" variant="ghost" onClick={undo}>
            <Undo2 size={16}/> Undo <Key>Z</Key>
        </Button>
    );

    if (!file) {
        return (
            <div className={styles.empty}>
                {loading ? <LoaderCircle className={styles.spin} size={24}/> : (
                    <>
                        <h1>{error ? "Files could not be loaded" : skippedCount > 0 ? "Only skipped files are left" : "Nothing to review right now"}</h1>
                        <p role={error ? "alert" : undefined}>{error || "New uploads appear here once they pass the malware scan."}</p>
                        <div className={styles.emptyActions}>
                            <Button type="button" variant="outline" onClick={() => void loadQueue()}><RefreshCw size={16}/> Check again {skippedCount === 0 && <Key>Enter</Key>}</Button>
                            {skippedCount > 0 && <Button type="button" onClick={reviewSkipped}>Review {skippedCount} skipped <Key>Enter</Key></Button>}
                            {undoButton}
                        </div>
                    </>
                )}
            </div>
        );
    }

    return (
        <div className={styles.page}>
            <div className={styles.viewer}>
                {searching && (
                    <PdfSearchBar
                        inputRef={search.inputRef}
                        pages={search.pages}
                        query={search.query}
                        result={search.result}
                        onClose={closeSearch}
                        onQuery={search.setQuery}
                        onStep={nextMatch}
                    />
                )}
                <div className={styles.preview} data-scroll-root ref={previewRef}>
                    <FilePreview
                        file={file}
                        key={file.id}
                        loadPdf={loadPdf}
                        overview={overview}
                        preview={preview}
                        search={search.result}
                        selectedPage={selectedPage}
                        zoom={zoomSteps[zoomStep]}
                        onNotes={setPdfNotes}
                        onOpenPage={openPage}
                        onPdf={setPdf}
                    />
                </div>
            </div>
            <aside className={styles.side} aria-label="File details and decision">
                <div className={styles.details}>
                    <p className={styles.course}>{file.course_tag}{file.course_name !== file.course_tag && ` · ${file.course_name}`}</p>
                    <h1 aria-live="polite" dir="auto">{file.name}</h1>
                    <div className={styles.badges}>
                        <Badge variant="success">Scan passed</Badge>
                        {file.visible && <Badge variant="info">Already public</Badge>}
                        {file.scan.duplicate_count > 0 && (
                            <Badge variant="warning">{file.scan.duplicate_count} identical {file.scan.duplicate_count === 1 ? "upload" : "uploads"}</Badge>
                        )}
                    </div>
                    <p className={styles.meta}>
                        {formatBytes(file.size)}{pageCount > 0 && ` · ${pageCount} ${pageCount === 1 ? "page" : "pages"}`} · Uploaded {dateFormatter.format(new Date(file.created_at))}
                        {file.download_count > 0 && ` · ${file.download_count} downloads`}
                    </p>
                    {isCheckable(file) && <p className={styles.meta}>{checkSummary(file)}</p>}
                    {file.scan.copy_count > 0 && (
                        <p className={styles.meta}>
                            Your decision also covers {file.scan.copy_count} identical {file.scan.copy_count === 1 ? "copy" : "copies"} in this course
                            {file.scan.public_copy_count > 0 && ` (${file.scan.public_copy_count} already public)`}. Approving keeps only one public.
                        </p>
                    )}
                    <div className={styles.links}>
                        <Link to={`/course-files?needs_attention=false&file_id=${file.id}`}>All details</Link>
                    </div>
                </div>

                {file.open_reports?.length ? (
                    <div className={styles.reports}>
                        <p>Reported by students</p>
                        <ul>
                            {file.open_reports.map((report, index) => (
                                <li key={report.created_at + index}>
                                    {fileReportReasonLabel(report.reason)}
                                    {report.details && <span dir="auto">{report.details}</span>}
                                </li>
                            ))}
                        </ul>
                    </div>
                ) : null}

                {!choosingReason && notes.length > 0 && (
                    <Notes index={noteIndex} more={(file.scan.preview?.more_hidden ?? 0) + (file.scan.check?.more_warnings ?? 0)} notes={notes} onNext={nextNote}/>
                )}

                {error && <p className={styles.error} role="alert">{error}</p>}
                {choosingReason ? (
                    <div className={styles.reasons} role="group" aria-label="Reason for rejecting">
                        <p>Why reject it?</p>
                        <span className={styles.hint}>Press a number, or use the arrow keys and Enter.</span>
                        {reasonOptions.map((reason, index) => (
                            <Button
                                key={reason.code}
                                aria-current={index === reasonIndex || undefined}
                                className={index === reasonIndex ? styles.selectedReason : undefined}
                                disabled={busy}
                                type="button"
                                variant="outline"
                                onClick={() => reject(reason.code)}
                            >
                                <span>{reason.label}</span>{index < 9 && <Key>{index + 1}</Key>}
                            </Button>
                        ))}
                        <Button disabled={busy} type="button" variant="ghost" onClick={() => setChoosingReason(false)}>Cancel <Key>Esc</Key></Button>
                    </div>
                ) : (
                    <div className={styles.actions}>
                        <Button disabled={busy} type="button" onClick={approve}><Check size={16}/> Approve <Key>A</Key></Button>
                        <Button disabled={busy} type="button" variant="destructive" onClick={startReject}><X size={16}/> Reject <Key>R</Key></Button>
                        <Button disabled={busy} type="button" variant="outline" onClick={skip}><SkipForward size={16}/> Skip <Key>S</Key></Button>
                        {undoButton}
                        {pageCount > 1 && (
                            <Button type="button" variant="ghost" onClick={() => overview ? openPage(selectedPage) : openOverview()}>
                                <LayoutGrid size={16}/> {overview ? "Back to reading" : "All pages"} <Key>V</Key>
                            </Button>
                        )}
                        {pdf && (
                            <Button type="button" variant="ghost" onClick={openSearch}><Search size={16}/> Search in file <Key>F</Key></Button>
                        )}
                        <Button type="button" variant="ghost" onClick={() => open("download")}><Download size={16}/> Download <Key>D</Key></Button>
                        {canPreviewCourseFile(file.type) && (
                            <Button type="button" variant="ghost" onClick={() => open("preview")}><ExternalLink size={16}/> Open in new tab <Key>O</Key></Button>
                        )}
                    </div>
                )}
                {!choosingReason && <PreviewKeys kind={previewKind(file)} overview={overview}/>}
                <p className={styles.progress}>
                    {decidedCount} reviewed{skippedCount > 0 && `, ${skippedCount} skipped`} this session
                </p>
            </aside>
        </div>
    );
}

/** Shows one thing to look at at a time, so a long list can't push the buttons away. */
function Notes({notes, index, more, onNext}: { notes: Note[]; index: number; more: number; onNext: () => void }) {
    const total = notes.length + more;
    const note = notes[index];
    return (
        <div className={styles.notes}>
            <p>{total} {total === 1 ? "thing" : "things"} to look at in this file{more > 0 && ` (${notes.length} listed)`}</p>
            <div aria-live="polite">
                {note && (
                    <>
                        <strong>{index + 1}. {noteLabels[note.kind] ?? "Hidden content"}{note.page ? `, page ${note.page}` : ""}</strong>
                        {note.text && <span dir="auto">{note.text}</span>}
                    </>
                )}
            </div>
            <Button size="sm" type="button" variant="outline" onClick={onNext}>
                {!note ? "Show" : notes.length > 1 ? "Next" : "Show again"} <Key>N</Key>
            </Button>
        </div>
    );
}

function FilePreview({file, preview, loadPdf, zoom, overview, search, selectedPage, onNotes, onOpenPage, onPdf}: {
    file: AdminCourseFileSummary;
    preview: Preview | null;
    loadPdf: (file: AdminCourseFileSummary) => Promise<ArrayBuffer>;
    zoom: number;
    overview: boolean;
    search: PdfSearchResult;
    selectedPage: number;
    onNotes: (notes: PdfNote[]) => void;
    onOpenPage: (page: number) => void;
    onPdf: (pdf: PDFDocumentProxy) => void;
}) {
    const [pdfState, setPdfState] = useState<"loading" | "ready" | "failed">("loading");
    const spinner = <div className={styles.noPreview}><LoaderCircle aria-label="Loading preview" className={styles.spin} size={24}/></div>;

    const kind = previewKind(file);
    if (!kind) {
        const waiting = isOfficeFile(file.type) && !file.scan.preview;
        return (
            <div className={styles.noPreview}>
                <FileText size={32}/>
                <strong>{waiting ? "The preview isn't ready yet" : isOfficeFile(file.type) ? "This file could not be converted for preview" : "No preview for this file type"}</strong>
                <span>{waiting ? "Previews are made once a day. Press S to skip it for now." : "Press D to download it, or S to skip it for now."}</span>
            </div>
        );
    }

    if (kind === "pdf") {
        if (pdfState === "failed") {
            return (
                <div className={styles.noPreview} role="alert">
                    <strong>This file could not be shown here</strong>
                    <span>{canPreviewCourseFile(file.type) && "Press O to open it in a new tab, or "}{canPreviewCourseFile(file.type) ? "D" : "Press D"} to download it.</span>
                </div>
            );
        }
        return (
            <>
                {pdfState === "loading" && spinner}
                <Suspense fallback={null}>
                    <PdfPages
                        load={() => loadPdf(file)}
                        overview={overview}
                        search={search}
                        selectedPage={selectedPage}
                        zoom={zoom}
                        onNotes={onNotes}
                        onOpenPage={onOpenPage}
                        onError={() => setPdfState("failed")}
                        onReady={pdf => {
                            setPdfState("ready");
                            onPdf(pdf);
                        }}
                    />
                </Suspense>
            </>
        );
    }

    if (preview?.error) return <div className={styles.noPreview} role="alert">{preview.error}</div>;
    if (!preview?.url) return spinner;
    if (kind === "video") return <video controls src={preview.url}/>;
    if (kind === "audio") return <audio controls src={preview.url}/>;
    return <img alt={file.name} referrerPolicy="no-referrer" src={preview.url} style={{width: zoom === 1 ? undefined : `${zoom * 100}%`, maxWidth: zoom === 1 ? undefined : "none"}}/>;
}

function PreviewKeys({kind, overview}: { kind: PreviewKind | null; overview: boolean }) {
    if (!kind) return null;
    const keys: [string, string][] = kind === "video" || kind === "audio"
        ? [["Space", "Play or pause"], ["← →", "Back or forward 10 seconds"]]
        : overview ? [["← → ↑ ↓", "Choose a page"], ["Enter", "Read that page"]]
        : [["↑ ↓", "Scroll"], ["Space", "Next screen"], ["Home End", "First or last page"], ["+ −", "Zoom"]];
    return (
        <dl className={styles.previewKeys}>
            {keys.map(([key, label]) => <div key={key}><dt><Key>{key}</Key></dt><dd>{label}</dd></div>)}
        </dl>
    );
}

/** Scrolls the file, or controls playback. Returns whether the key was used. */
function movePreview(container: HTMLElement | null, event: KeyboardEvent) {
    if (!container) return false;
    const media = container.querySelector<HTMLMediaElement>("video, audio");
    if (media) {
        if (event.key === " ") {
            if (event.repeat) return true;
            if (media.paused) void media.play().catch(() => undefined);
            else media.pause();
        } else if (event.key === "ArrowLeft") {
            media.currentTime = Math.max(media.currentTime - 10, 0);
        } else if (event.key === "ArrowRight") {
            media.currentTime += 10;
        } else {
            return false;
        }
        return true;
    }

    const screen = container.clientHeight * 0.9;
    // Smooth scrolling can't keep up with a held key.
    const smooth = !event.repeat && !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const behavior: ScrollBehavior = smooth ? "smooth" : "instant";
    const scroll = (top: number, left = 0) => container.scrollBy({top, left, behavior});
    switch (event.key) {
    case "ArrowDown": scroll(120); break;
    case "ArrowUp": scroll(-120); break;
    case "ArrowRight": scroll(0, 120); break;
    case "ArrowLeft": scroll(0, -120); break;
    case "PageDown": scroll(screen); break;
    case "PageUp": scroll(-screen); break;
    case " ": scroll(event.shiftKey ? -screen : screen); break;
    case "Home": container.scrollTo({top: 0, behavior: "instant"}); break;
    case "End": container.scrollTo({top: container.scrollHeight, behavior: "instant"}); break;
    default: return false;
    }
    return true;
}

/** The page at the top of the visible area. */
function currentPage(container: HTMLElement | null) {
    const middle = container ? container.getBoundingClientRect().top + container.clientHeight / 2 : 0;
    const page = pageElements(container).find(element => element.getBoundingClientRect().bottom >= middle);
    return Number(page?.dataset.page ?? 1);
}

function scrollToPage(container: HTMLElement | null, page: number, block: ScrollLogicalPosition) {
    pageElements(container)[page - 1]?.scrollIntoView({block, behavior: "instant"});
}

/** Returns the page an arrow key leads to in the overview, or null for other keys. */
function moveSelection(container: HTMLElement | null, selected: number, key: string) {
    const pages = pageElements(container);
    if (pages.length === 0) return null;
    const nextRow = pages.findIndex(page => page.offsetTop > pages[0].offsetTop);
    const columns = nextRow < 0 ? pages.length : nextRow;
    const steps: Record<string, number> = {ArrowLeft: -1, ArrowRight: 1, ArrowUp: -columns, ArrowDown: columns};
    if (key === "Home") return 1;
    if (key === "End") return pages.length;
    if (!(key in steps)) return null;
    const next = selected + steps[key];
    if (next < 1) return key === "ArrowUp" ? selected : 1;
    return Math.min(next, pages.length);
}

function pageElements(container: HTMLElement | null) {
    return [...container?.querySelectorAll<HTMLElement>("[data-page]") ?? []];
}

type PreviewKind = "pdf" | "image" | "video" | "audio";

function previewKind(file: AdminCourseFileSummary): PreviewKind | null {
    if (isOfficeFile(file.type)) return file.scan.preview?.converted ? "pdf" : null;
    if (!canPreviewCourseFile(file.type)) return null;
    const mediaType = file.type.split(";", 1)[0].trim().toLowerCase();
    if (mediaType === "application/pdf") return "pdf";
    if (mediaType.startsWith("video/")) return "video";
    return mediaType.startsWith("audio/") ? "audio" : "image";
}

function isCheckable(file: AdminCourseFileSummary) {
    const kind = previewKind(file);
    return kind === "pdf" || kind === "image";
}

function checkSummary({scan: {check}}: AdminCourseFileSummary) {
    if (!check?.version) return "Content check: not done yet";
    const warnings = (check.warnings?.length ?? 0) + (check.more_warnings ?? 0);
    const pages = `${check.pages} ${check.pages === 1 ? "page" : "pages"} checked`;
    return `Content check: ${pages}, ${warnings === 0 ? "no warnings" : `${warnings} ${warnings === 1 ? "warning" : "warnings"}`}. It can miss things, especially abusive Arabic wording.`;
}

/** Identical uploads in one course share a decision. */
function contentKey(file: AdminCourseFileSummary) {
    return file.scan.sha256 ? `${file.course_tag}:${file.scan.sha256}` : file.id;
}

/** Keeps the first of each set of identical uploads, with the reports of all of them. */
function groupCopies(files: AdminCourseFileSummary[]) {
    const groups = new Map<string, AdminCourseFileSummary>();
    for (const file of files) {
        const key = contentKey(file);
        const first = groups.get(key);
        groups.set(key, first ? {...first, open_reports: [...first.open_reports ?? [], ...file.open_reports ?? []]} : file);
    }
    return [...groups.values()];
}

/** Loads the current file's preview, and the next one's so it opens faster. */
function usePreview(file?: AdminCourseFileSummary, next?: AdminCourseFileSummary) {
    const links = useRef(new Map<string, { promise: Promise<string>; createdAt: number }>());
    const prefetched = useRef<{ fileId: string; promise: Promise<ArrayBuffer> } | null>(null);
    const [preview, setPreview] = useState<Preview | null>(null);

    const getLink = useCallback((target: AdminCourseFileSummary) => {
        const cached = links.current.get(target.id);
        // Links last 15 minutes.
        if (cached && Date.now() - cached.createdAt < 10 * 60_000) return cached.promise;
        const promise = getAdminCourseFileLink(target.id, "preview").then(link => link.url);
        promise.catch(() => links.current.delete(target.id));
        links.current.set(target.id, {promise, createdAt: Date.now()});
        return promise;
    }, []);

    const loadPdf = useCallback((target: AdminCourseFileSummary) => {
        const ready = prefetched.current;
        if (ready?.fileId !== target.id) return fetchPdf(target);
        // The PDF reader takes over the buffer, so it can only be used once.
        prefetched.current = null;
        return ready.promise.catch(() => fetchPdf(target));
    }, []);

    useEffect(() => {
        const kind = file && previewKind(file);
        if (!file || !kind || kind === "pdf") return;
        let current = true;
        getLink(file)
            .then(url => current && setPreview({fileId: file.id, url}))
            .catch(err => current && setPreview({fileId: file.id, error: errorMessage(err, "Could not open the preview.")}));
        return () => {
            current = false;
        };
    }, [file, getLink]);

    useEffect(() => {
        const kind = next && previewKind(next);
        if (!next || !kind) return;
        if (kind !== "pdf") {
            getLink(next).catch(() => undefined);
        } else if (next.size <= maxPrefetchBytes && prefetched.current?.fileId !== next.id) {
            const promise = fetchPdf(next);
            promise.catch(() => undefined);
            prefetched.current = {fileId: next.id, promise};
        }
    }, [next, getLink]);

    return {preview: preview && preview.fileId === file?.id ? preview : null, loadPdf};
}

function fetchPdf(file: AdminCourseFileSummary) {
    return isOfficeFile(file.type) ? getAdminCourseFilePreview(file.id) : getAdminCourseFileContent(file.id);
}

function Key({children}: { children: ReactNode }) {
    return <kbd className={styles.key}>{children}</kbd>;
}

function isTyping(target: EventTarget | null) {
    return target instanceof HTMLElement && (target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName));
}

function isControl(target: EventTarget | null) {
    return target instanceof Element && Boolean(target.closest("button, a, video, audio"));
}

function errorMessage(err: unknown, fallback: string) {
    return err instanceof Error && err.message ? err.message : fallback;
}

function formatBytes(value: number) {
    if (value < 1024 * 1024) return `${Math.max(Math.round(value / 1024), 1)} KB`;
    return `${(value / 1024 / 1024).toFixed(1)} MB`;
}
