import {Suspense, lazy, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState} from "react";
import type {PDFDocumentProxy} from "pdfjs-dist";
import {Check, Download, ExternalLink, FileText, LayoutGrid, PanelRight, RefreshCw, Search, SkipForward, Undo2, X} from "lucide-react";
import {canPreviewCourseFile, isOfficeFile, openCourseFile} from "@/components/admin/course_file_links";
import type {PdfNote} from "@/components/admin/pdf_pages";
import {PdfSearchBar, type PdfSearchResult, usePdfSearch} from "@/components/admin/pdf_search";
import {useDetails} from "@/components/details/details_context";
import {scrollWithKey, useQueueKeys} from "@/components/queue/keys";
import queueStyles from "@/components/queue/queue.module.scss";
import {ReasonPicker, useReasonChoice} from "@/components/queue/reason_picker";
import {Badge} from "@/components/ui/badge";
import {Button} from "@/components/ui/button";
import {isCovered} from "@/components/ui/dialog";
import {Key} from "@/components/ui/key";
import {Empty, ErrorNotice, Loading, Spinner, usePageTitle} from "@/components/ui/page";
import {useAdminData} from "@/layouts/admin_data";
import {
    type AdminCourseFileSummary,
    getAdminCourseFileContent,
    getAdminCourseFileLink,
    getAdminCourseFilePreview,
    listCourseFilesReadyForReview,
    reopenCourseFile,
    setCourseFileVisibility,
} from "@/lib/admin_api";
import {announce, useChanges} from "@/lib/changes";
import {sortFileReasons} from "@/lib/file_decisions";
import {fileReportReasonLabel} from "@/lib/file_reports";
import {count, errorMessage, formatBytes, formatDate, formatNumber} from "@/lib/format";
import styles from "./course_file_review.module.scss";

const PdfPages = lazy(() => import("@/components/admin/pdf_pages"));

type Decision = { file: AdminCourseFileSummary; action: "approve" | "reject" | "skip" };
type Note = { kind: string; page?: number; text?: string };
type Preview = { fileId: string; url?: string; error?: string };

const zoomSteps = [0.5, 0.75, 1, 1.25, 1.5, 2, 3];
const defaultZoom = 2;
// Larger files are only fetched once they are on screen.
const maxPrefetchBytes = 20 * 1024 * 1024;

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

export function CourseFileReviewPage() {
    const [queue, setQueue] = useState<AdminCourseFileSummary[]>([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");
    const [busy, setBusy] = useState(false);
    const [history, setHistory] = useState<Decision[]>([]);
    const [zoomStep, setZoomStep] = useState(defaultZoom);
    const [pdf, setPdf] = useState<PDFDocumentProxy | null>(null);
    const [overview, setOverview] = useState(false);
    const [selectedPage, setSelectedPage] = useState(1);
    const [pdfNotes, setPdfNotes] = useState<PdfNote[]>([]);
    const [noteIndex, setNoteIndex] = useState(-1);
    const handled = useRef(new Set<string>());
    const busyRef = useRef(false);
    const previewRef = useRef<HTMLDivElement>(null);
    const {reasons, counts} = useAdminData();
    const details = useDetails();
    const pageCount = pdf?.numPages ?? 0;
    usePageTitle("Review files");
    const search = usePdfSearch(pdf, useCallback(() => currentPage(previewRef.current), []));
    const {show: showSearch, close: closeSearch, step: stepSearch, open: searching} = search;

    const reasonOptions = useMemo(() => sortFileReasons(reasons), [reasons]);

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
            const {file: decided} = await setCourseFileVisibility(file.id, {visible: true, include_copies: true});
            advance({file, action: "approve"});
            announce({kind: "file", file: decided});
        });
    }, [advance, file, run]);

    const reject = useCallback((reasonCode: string) => {
        if (!file) return;
        void run(async () => {
            const {file: decided} = await setCourseFileVisibility(file.id, {visible: false, reason_code: reasonCode, include_copies: true});
            advance({file, action: "reject"});
            announce({kind: "file", file: decided});
        });
    }, [advance, file, run]);

    const skip = useCallback(() => {
        if (file && !busyRef.current) advance({file, action: "skip"});
    }, [advance, file]);

    const choice = useReasonChoice(reasonOptions, reject);
    const {cancel: closeReasons} = choice;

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
            if (last.action !== "skip") announce({kind: "file", file: (await reopenCourseFile(last.file.id, last.file.visible)).file});
            handled.current.delete(contentKey(last.file));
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
        closeReasons();
        if (document.activeElement instanceof HTMLElement && document.activeElement.closest("[data-queue]")) document.activeElement.blur();
    }, [closeReasons, file?.id]);

    // The details panel can decide on this file too, or send it to be scanned again.
    useChanges(change => {
        if (change.kind !== "file" || busyRef.current || change.file.id !== file?.id) return;
        if (change.file.reviewed) advance({file, action: change.file.visible ? "approve" : "reject"});
        else if (change.file.scan.status !== "clean") setQueue(current => current.filter(item => item.id !== file.id));
    });

    // The browser's own search can't read the pages, because they are images.
    useEffect(() => {
        if (!pdf) return;
        function onKeyDown(event: KeyboardEvent) {
            if ((!event.ctrlKey && !event.metaKey) || event.altKey || event.shiftKey || event.key.toLowerCase() !== "f" || isCovered()) return;
            event.preventDefault();
            openSearch();
        }
        window.addEventListener("keydown", onKeyDown);
        return () => window.removeEventListener("keydown", onKeyDown);
    }, [openSearch, pdf]);

    useQueueKeys((key, event) => {
        if (!file) {
            if (event.repeat || loading) return false;
            if (key === "z") undo();
            else if (key === "Enter" && skippedCount > 0) reviewSkipped();
            else if (key === "Enter") void loadQueue();
            else return false;
            return true;
        }

        if (choice.open) {
            if (key === "z" && !event.repeat) {
                choice.cancel();
                return true;
            }
            return choice.onKey(key, event.repeat);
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
        else if (key === "r") choice.start();
        else if (key === "s") skip();
        else if (key === "z") undo();
        else if (key === "v" && pageCount > 1) openOverview();
        else if (key === "f" && pdf) openSearch();
        else if (key === "n" && notes.length > 0) nextNote();
        else if (key === "d") open("download");
        else if (key === "o" && canPreviewCourseFile(file.type)) open("preview");
        else if (key === "i") details.open("file", file.id);
        else if (key === "+" || key === "=") setZoomStep(current => Math.min(current + 1, zoomSteps.length - 1));
        else if (key === "-") setZoomStep(current => Math.max(current - 1, 0));
        else if (key === "0") setZoomStep(defaultZoom);
        else return false;
        return true;
    });

    const undoButton = (
        <Button disabled={busy || history.length === 0} data-undo type="button" variant="ghost" onClick={undo}>
            <Undo2 size={16}/> Undo <Key>Z</Key>
        </Button>
    );

    if (!file) {
        if (loading) {
            return (
                <div className={queueStyles.queue}>
                    <div className={styles.viewer}><div className={styles.preview}/></div>
                    <div className={queueStyles.side}><Loading boxes={1}/><Loading boxes={4} shape="buttons"/></div>
                </div>
            );
        }
        return (
            <div className={queueStyles.done} data-queue>
                <Empty
                    alert={Boolean(error)}
                    actions={(
                        <>
                            {skippedCount > 0 && <Button type="button" onClick={reviewSkipped}>Review {formatNumber(skippedCount)} skipped <Key>Enter</Key></Button>}
                            <Button type="button" variant="outline" onClick={() => void loadQueue()}><RefreshCw size={16}/> Check again {skippedCount === 0 && <Key>Enter</Key>}</Button>
                            {history.length > 0 && undoButton}
                        </>
                    )}
                    title={error ? "The files could not be loaded" : skippedCount > 0 ? "Only skipped files are left" : "No files to review"}
                >
                    {error || "New uploads appear here once they pass the malware scan."}
                </Empty>
            </div>
        );
    }

    return (
        <div className={queueStyles.queue} data-queue>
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

            <aside aria-label="Decision" className={queueStyles.side}>
                <div className={styles.about}>
                    <p>{file.course_tag}{file.course_name !== file.course_tag && ` · ${file.course_name}`}</p>
                    <h1 aria-live="polite" dir="auto">{file.name}</h1>
                    <p>
                        {formatBytes(file.size)}{pageCount > 0 && ` · ${count(pageCount, "page")}`} · {formatDate(file.created_at)}
                        {file.download_count > 0 && ` · ${count(file.download_count, "download")}`}
                    </p>
                    {file.visible && <div><Badge variant="info">Already public</Badge></div>}
                    {file.scan.copy_count > 0 && (
                        <p>
                            Your decision also covers {count(file.scan.copy_count, "identical copy", "identical copies")} in this course
                            {file.scan.public_copy_count > 0 && ` (${file.scan.public_copy_count} already public)`}. Approving keeps only one public.
                        </p>
                    )}
                    {file.scan.duplicate_count > file.scan.copy_count && <p>{count(file.scan.duplicate_count, "identical upload")} on SpaceRead in total.</p>}
                </div>

                {file.open_reports?.length ? (
                    <div className={styles.reports}>
                        <strong>Reported by students</strong>
                        <ul>
                            {file.open_reports.map((report, index) => (
                                <li key={report.created_at + index}>
                                    {fileReportReasonLabel(report.reason)}
                                    {report.details && <p dir="auto">{report.details}</p>}
                                </li>
                            ))}
                        </ul>
                    </div>
                ) : null}

                {!choice.open && (notes.length > 0 || isCheckable(file)) && (
                    <Notes check={isCheckable(file) ? checkSummary(file) : undefined} index={noteIndex} more={(file.scan.preview?.more_hidden ?? 0) + (file.scan.check?.more_warnings ?? 0)} notes={notes} onNext={nextNote}/>
                )}

                {error && <ErrorNotice>{error}</ErrorNotice>}
                {choice.open ? (
                    <ReasonPicker busy={busy} reasons={reasonOptions} selected={choice.selected} title="Why reject it?" onCancel={choice.cancel} onPick={reject}/>
                ) : (
                    <>
                        <div className={queueStyles.actions}>
                            <Button disabled={busy} type="button" onClick={approve}><Check size={16}/> Approve <Key>A</Key></Button>
                            <Button disabled={busy} type="button" variant="destructive" onClick={() => choice.start()}><X size={16}/> Reject <Key>R</Key></Button>
                            <Button disabled={busy} type="button" variant="outline" onClick={skip}><SkipForward size={16}/> Skip <Key>S</Key></Button>
                            {undoButton}
                        </div>
                        <div className={`${queueStyles.actions} ${styles.tools}`}>
                            {pageCount > 1 && (
                                <Button size="sm" type="button" variant="ghost" onClick={() => overview ? openPage(selectedPage) : openOverview()}>
                                    <LayoutGrid size={16}/> {overview ? "Back to reading" : "All pages"} <Key>V</Key>
                                </Button>
                            )}
                            {pdf && <Button size="sm" type="button" variant="ghost" onClick={openSearch}><Search size={16}/> Search in file <Key>F</Key></Button>}
                            <Button size="sm" type="button" variant="ghost" onClick={() => open("download")}><Download size={16}/> Download <Key>D</Key></Button>
                            {canPreviewCourseFile(file.type) && (
                                <Button size="sm" type="button" variant="ghost" onClick={() => open("preview")}><ExternalLink size={16}/> Open in new tab <Key>O</Key></Button>
                            )}
                            <Button size="sm" type="button" variant="ghost" onClick={() => details.open("file", file.id)}><PanelRight size={16}/> Details <Key>I</Key></Button>
                        </div>
                        <PreviewKeys kind={previewKind(file)} overview={overview}/>
                    </>
                )}
                <p className={queueStyles.progress}>
                    {counts && `${formatNumber(counts.course_files)} waiting`}
                    {decidedCount > 0 && ` · ${formatNumber(decidedCount)} decided`}
                    {skippedCount > 0 && ` · ${formatNumber(skippedCount)} skipped`}
                </p>
            </aside>
        </div>
    );
}

/** Shows one thing to look at at a time, so a long list can't push the buttons away. */
function Notes({notes, check, index, more, onNext}: { notes: Note[]; check?: string; index: number; more: number; onNext: () => void }) {
    const total = notes.length + more;
    const note = notes[index];
    return (
        <div className={styles.notes} data-found={total > 0 || undefined}>
            {total > 0 && <strong>{count(total, "thing")} to look at{more > 0 && ` (${notes.length} listed)`}</strong>}
            <div aria-live="polite">
                {note && (
                    <>
                        <strong>{index + 1}. {noteLabels[note.kind] ?? "Hidden content"}{note.page ? `, page ${note.page}` : ""}</strong>
                        {note.text && <p dir="auto">{note.text}</p>}
                    </>
                )}
            </div>
            {total > 0 && (
                <Button size="sm" type="button" variant="outline" onClick={onNext}>
                    {!note ? "Show" : notes.length > 1 ? "Next" : "Show again"} <Key>N</Key>
                </Button>
            )}
            {check && <span>{check}</span>}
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
    const spinner = <div aria-label="Loading preview" className={styles.noPreview} role="status"><Spinner size={24}/></div>;

    const kind = previewKind(file);
    if (!kind) {
        const waiting = isOfficeFile(file.type) && !file.scan.preview;
        return (
            <div className={styles.noPreview}>
                <FileText size={32}/>
                <strong>{waiting ? "The preview isn't ready yet" : isOfficeFile(file.type) ? "This file could not be converted for preview" : "No preview for this file type"}</strong>
                <span>{waiting ? "Previews are made once a day. Skip it for now." : "Download it, or skip it for now."}</span>
            </div>
        );
    }

    if (kind === "pdf") {
        if (pdfState === "failed") {
            return (
                <div className={styles.noPreview} role="alert">
                    <strong>This file could not be shown here</strong>
                    <span>{canPreviewCourseFile(file.type) ? "Open it in a new tab or download it instead." : "Download it instead."}</span>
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

    return scrollWithKey(container, event);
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
    if (!check?.version) return "Not checked for harmful content yet.";
    const warnings = (check.warnings?.length ?? 0) + (check.more_warnings ?? 0);
    return `${count(check.pages, "page")} checked for harmful content${warnings === 0 ? ", nothing found" : ""}. The check can miss things, especially abusive Arabic.`;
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
