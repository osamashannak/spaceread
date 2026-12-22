import {type ReactNode, useCallback, useEffect, useMemo, useRef, useState} from "react";
import {Link} from "react-router-dom";
import {Check, FileText, LoaderCircle, RefreshCw, SkipForward, Undo2, X} from "lucide-react";
import {CourseFileLinks, canPreviewCourseFile} from "@/components/admin/course_file_links";
import {useAdminEntityDrawer} from "@/components/admin/entity_drawer";
import {Badge} from "@/components/ui/badge";
import {Button} from "@/components/ui/button";
import {
    type AdminCourseFileSummary,
    getAdminCourseFileLink,
    listCourseFilesReadyForReview,
    reopenCourseFile,
    setCourseFileVisibility,
} from "@/lib/admin_api";
import styles from "./course_file_review.module.scss";

type Decision = { file: AdminCourseFileSummary; action: "approve" | "reject" | "skip" };
type Preview = { fileId: string; url?: string; error?: string };

// The reasons that usually apply to files come first, so they get the low number keys.
const fileReasons = ["copyright_or_file_policy", "irrelevant_or_low_quality", "personal_or_sensitive_info", "spam"];

const dateFormatter = new Intl.DateTimeFormat(undefined, {dateStyle: "medium"});

export function CourseFileReviewPage() {
    const [queue, setQueue] = useState<AdminCourseFileSummary[]>([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");
    const [busy, setBusy] = useState(false);
    const [choosingReason, setChoosingReason] = useState(false);
    const [history, setHistory] = useState<Decision[]>([]);
    const [previewFocused, setPreviewFocused] = useState(false);
    const handled = useRef(new Set<string>());
    const busyRef = useRef(false);
    const mouseOverPreview = useRef(false);
    const {reasons} = useAdminEntityDrawer();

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
                const next = files.filter(file => !handled.current.has(file.id));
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
    const preview = usePreview(file, queue[1]);
    const skippedCount = history.filter(item => item.action === "skip").length;
    const decidedCount = history.length - skippedCount;

    const advance = useCallback((decision: Decision) => {
        handled.current.add(decision.file.id);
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
            await setCourseFileVisibility(file.id, {visible: true});
            advance({file, action: "approve"});
        });
    }, [advance, file, run]);

    const reject = useCallback((reasonCode: string) => {
        if (!file) return;
        void run(async () => {
            await setCourseFileVisibility(file.id, {visible: false, reason_code: reasonCode});
            advance({file, action: "reject"});
        });
    }, [advance, file, run]);

    const skip = useCallback(() => {
        if (file && !busyRef.current) advance({file, action: "skip"});
    }, [advance, file]);

    const undo = useCallback(() => {
        const last = history[history.length - 1];
        if (!last) return;
        void run(async () => {
            if (last.action !== "skip") await reopenCourseFile(last.file.id, last.file.visible);
            handled.current.delete(last.file.id);
            setChoosingReason(false);
            setHistory(current => current.slice(0, -1));
            setQueue(current => [last.file, ...current.filter(item => item.id !== last.file.id)]);
        });
    }, [history, run]);

    useEffect(() => {
        function onKeyDown(event: KeyboardEvent) {
            if (event.repeat || event.ctrlKey || event.metaKey || event.altKey || isTyping(event.target)) return;
            // Ignore keys while a details drawer covers the page.
            if (document.querySelector("[role=dialog]")) return;

            const key = event.key.toLowerCase();
            if (choosingReason) {
                const option = reasonOptions[Number(key) - 1];
                if (key === "escape") setChoosingReason(false);
                else if (/^[1-9]$/.test(key) && option) reject(option.code);
                else if (key === "z") undo();
                else return;
            } else if (key === "z") {
                undo();
            } else if (!file) {
                return;
            } else if (key === "a") {
                approve();
            } else if (key === "r") {
                setChoosingReason(true);
            } else if (key === "s") {
                skip();
            } else {
                return;
            }
            event.preventDefault();
        }

        window.addEventListener("keydown", onKeyDown);
        return () => window.removeEventListener("keydown", onKeyDown);
    }, [approve, choosingReason, file, reasonOptions, reject, skip, undo]);

    const takeFocus = useCallback(() => {
        if (document.activeElement instanceof HTMLIFrameElement) {
            document.activeElement.blur();
            window.focus();
        }
        setPreviewFocused(false);
    }, []);

    // Key presses go to the PDF viewer while it has focus. It also takes focus
    // when it loads, so only leave it there while the mouse is over the preview.
    useEffect(() => {
        const check = () => window.setTimeout(() => {
            const focused = document.activeElement instanceof HTMLIFrameElement;
            if (focused && !mouseOverPreview.current) takeFocus();
            else setPreviewFocused(focused);
        });
        window.addEventListener("blur", check);
        window.addEventListener("focus", check);
        return () => {
            window.removeEventListener("blur", check);
            window.removeEventListener("focus", check);
        };
    }, [takeFocus]);

    // A new file replaces the viewer, so shortcuts should work straight away.
    useEffect(takeFocus, [file?.id, takeFocus]);

    function reviewSkipped() {
        for (const item of history) {
            if (item.action === "skip") handled.current.delete(item.file.id);
        }
        setHistory(current => current.filter(item => item.action !== "skip"));
        void loadQueue();
    }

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
                            <Button type="button" variant="outline" onClick={() => void loadQueue()}><RefreshCw size={16}/> Check again</Button>
                            {skippedCount > 0 && <Button type="button" onClick={reviewSkipped}>Review {skippedCount} skipped</Button>}
                            {undoButton}
                        </div>
                    </>
                )}
            </div>
        );
    }

    return (
        <div className={styles.page}>
            <div
                className={styles.preview}
                onMouseEnter={() => {
                    mouseOverPreview.current = true;
                }}
                onMouseLeave={() => {
                    mouseOverPreview.current = false;
                    takeFocus();
                }}
            >
                <FilePreview file={file} preview={preview}/>
            </div>
            <aside className={styles.side} aria-label="File details and decision">
                <div className={styles.details}>
                    <p className={styles.course}>{file.course_tag}{file.course_name !== file.course_tag && ` · ${file.course_name}`}</p>
                    <h1 dir="auto">{file.name}</h1>
                    <div className={styles.badges}>
                        <Badge variant="success">Scan passed</Badge>
                        {file.visible && <Badge variant="info">Already public</Badge>}
                        {file.scan.duplicate_count > 0 && (
                            <Badge variant="warning">{file.scan.duplicate_count} identical {file.scan.duplicate_count === 1 ? "upload" : "uploads"}</Badge>
                        )}
                    </div>
                    <p className={styles.meta}>
                        {formatBytes(file.size)} · Uploaded {dateFormatter.format(new Date(file.created_at))}
                        {file.download_count > 0 && ` · ${file.download_count} downloads`}
                    </p>
                    <div className={styles.links}>
                        <CourseFileLinks file={file}/>
                        <Link to={`/course-files?needs_attention=false&file_id=${file.id}`}>All details</Link>
                    </div>
                </div>

                {error && <p className={styles.error} role="alert">{error}</p>}
                {previewFocused && (
                    <button className={styles.paused} type="button" onClick={takeFocus}>
                        Shortcuts are paused while you use the preview. Move the mouse here to resume.
                    </button>
                )}

                {choosingReason ? (
                    <div className={styles.reasons} role="group" aria-label="Reason for rejecting">
                        <p>Why reject it?</p>
                        {reasonOptions.map((reason, index) => (
                            <Button key={reason.code} disabled={busy} type="button" variant="outline" onClick={() => reject(reason.code)}>
                                <span>{reason.label}</span>{index < 9 && <Key>{index + 1}</Key>}
                            </Button>
                        ))}
                        <Button disabled={busy} type="button" variant="ghost" onClick={() => setChoosingReason(false)}>Cancel <Key>Esc</Key></Button>
                    </div>
                ) : (
                    <div className={styles.actions}>
                        <Button disabled={busy} type="button" onClick={approve}><Check size={16}/> Approve <Key>A</Key></Button>
                        <Button disabled={busy} type="button" variant="destructive" onClick={() => setChoosingReason(true)}><X size={16}/> Reject <Key>R</Key></Button>
                        <Button disabled={busy} type="button" variant="outline" onClick={skip}><SkipForward size={16}/> Skip <Key>S</Key></Button>
                        {undoButton}
                    </div>
                )}
                <p className={styles.progress}>
                    {decidedCount} reviewed{skippedCount > 0 && `, ${skippedCount} skipped`} this session
                </p>
            </aside>
        </div>
    );
}

function FilePreview({file, preview}: { file: AdminCourseFileSummary; preview: Preview | null }) {
    if (!canPreviewCourseFile(file.type)) {
        return (
            <div className={styles.noPreview}>
                <FileText size={32}/>
                <strong>No preview for this file type</strong>
                <span>Download it to check the contents, or skip it for now.</span>
            </div>
        );
    }
    if (preview?.error) return <div className={styles.noPreview} role="alert">{preview.error}</div>;
    if (!preview?.url) return <div className={styles.noPreview}><LoaderCircle className={styles.spin} size={24}/></div>;

    const kind = file.type.split("/")[0];
    // Keys make sure the browser drops the previous file's viewer.
    if (kind === "image") return <img key={file.id} alt={file.name} referrerPolicy="no-referrer" src={preview.url}/>;
    if (kind === "video") return <video key={file.id} controls src={preview.url}/>;
    if (kind === "audio") return <audio key={file.id} controls src={preview.url}/>;
    return <iframe key={file.id} referrerPolicy="no-referrer" src={`${preview.url}#navpanes=0&view=FitH`} title={`Preview of ${file.name}`}/>;
}

/** Signs the current file's preview link, and the next one's so it opens faster. */
function usePreview(file?: AdminCourseFileSummary, next?: AdminCourseFileSummary) {
    const links = useRef(new Map<string, { promise: Promise<string>; createdAt: number }>());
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

    useEffect(() => {
        if (!file || !canPreviewCourseFile(file.type)) return;
        let current = true;
        getLink(file)
            .then(url => current && setPreview({fileId: file.id, url}))
            .catch(err => current && setPreview({fileId: file.id, error: errorMessage(err, "Could not open the preview.")}));
        return () => {
            current = false;
        };
    }, [file, getLink]);

    useEffect(() => {
        if (next && canPreviewCourseFile(next.type)) getLink(next).catch(() => undefined);
    }, [next, getLink]);

    return preview && preview.fileId === file?.id ? preview : null;
}

function Key({children}: { children: ReactNode }) {
    return <kbd className={styles.key}>{children}</kbd>;
}

function isTyping(target: EventTarget | null) {
    return target instanceof HTMLElement && (target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName));
}

function errorMessage(err: unknown, fallback: string) {
    return err instanceof Error && err.message ? err.message : fallback;
}

function formatBytes(value: number) {
    if (value < 1024 * 1024) return `${Math.max(Math.round(value / 1024), 1)} KB`;
    return `${(value / 1024 / 1024).toFixed(1)} MB`;
}
