import dayjs from "dayjs";
import relativeTime from 'dayjs/plugin/relativeTime';
import {formatBytes, getIconFromMIME} from "../../utils.tsx";
import {CourseFileAPI} from "../../typed/course.ts";
import styles from "../../styles/components/course/file.module.scss";
import {getDownloadLink, getPreviewLink} from "../../api/course.ts";
import {useModal} from "../provider/modal.tsx";
import PdfPreviewModal from "../modal/pdf_preview_modal.tsx";
import ReportFileModal from "../modal/report_file_modal.tsx";
import ImagePreviewModal, {type PreviewKind} from "../modal/image_preview_modal.tsx";

dayjs.extend(relativeTime);

// Must match coursefile.PreviewContentType on the server; GIFs are download-only.
const PREVIEWABLE_IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);
const PREVIEWABLE_VIDEO_TYPES = new Set(["video/mp4", "video/webm"]);
const PREVIEWABLE_AUDIO_TYPES = new Set(["audio/mpeg", "audio/mp4", "audio/wav"]);

function previewKind(mimeType: string): PreviewKind | null {
    if (PREVIEWABLE_IMAGE_TYPES.has(mimeType)) return "image";
    if (PREVIEWABLE_VIDEO_TYPES.has(mimeType)) return "video";
    if (PREVIEWABLE_AUDIO_TYPES.has(mimeType)) return "audio";
    return null;
}

export default function File(props: CourseFileAPI) {
    const modal = useModal();
    const mimeType = props.type.split(";", 1)[0].trim().toLowerCase();
    const isPdf = mimeType === "application/pdf";
    const mediaKind = previewKind(mimeType);
    const canPreview = isPdf || mediaKind !== null;
    const downloadUrl = getDownloadLink(props.id);
    const uploadedAt = dayjs(props.created_at);

    const content = (
        <>
            <div className={styles.fileIcon}>
                {getIconFromMIME(props.type)}
            </div>
            <div className={styles.fileBody}>
                <div className={styles.fileMain}>
                    <h3 className={styles.fileName} dir="auto">
                        {props.name}
                    </h3>
                    <div className={styles.fileMeta}>
                        <span>{formatBytes(props.size)}</span>
                        <span className={styles.metaDivider}/>
                        <time
                            dateTime={uploadedAt.toISOString()}
                            title={uploadedAt.format("MMM D, YYYY h:mm A")}
                        >{uploadedAt.fromNow()}</time>
                    </div>
                </div>
                <div className={styles.fileStats}>
                    <span className={styles.downloads}>
                        <svg aria-hidden="true" xmlns="http://www.w3.org/2000/svg" width="1em" height="1em"
                             viewBox="0 0 24 24">
                            <path fill="currentColor"
                                  d="M12 3a1 1 0 0 1 1 1v8.59l2.3-2.3a1 1 0 1 1 1.4 1.42l-4 4a1 1 0 0 1-1.4 0l-4-4a1 1 0 1 1 1.4-1.42l2.3 2.3V4a1 1 0 0 1 1-1ZM5 19a1 1 0 0 1 1-1h12a1 1 0 1 1 0 2H6a1 1 0 0 1-1-1Z"/>
                        </svg>
                        {props.download_count.toLocaleString()}
                    </span>
                    <span className={styles.downloadLink}>{canPreview ? "Preview" : "Download"}</span>
                </div>
            </div>
        </>
    );

    return (
        <article className={styles.fileWrapper}>
            {canPreview ? (
                <button
                    className={styles.file}
                    type="button"
                    aria-label={`Preview ${props.name}`}
                    aria-haspopup="dialog"
                    title={props.name}
                    onClick={() => {
                        if (isPdf) {
                            modal.openModal(PdfPreviewModal, {file: props});
                            return;
                        }
                        modal.openModal(ImagePreviewModal, {
                            kind: mediaKind ?? "image",
                            title: props.name,
                            downloadUrl,
                            loadSrc: (signal: AbortSignal) => getPreviewLink(props.id, signal),
                        });
                    }}
                >
                    {content}
                </button>
            ) : (
                <a
                    className={styles.file}
                    target="_blank"
                    href={downloadUrl}
                    rel="noreferrer nofollow"
                    aria-label={`Download ${props.name}`}
                    title={props.name}
                >
                    {content}
                </a>
            )}
            <button
                className={styles.reportButton}
                type="button"
                aria-label={`Report ${props.name}`}
                aria-haspopup="dialog"
                title="Report file"
                onClick={() => modal.openModal(ReportFileModal, {fileId: props.id, fileName: props.name})}
            >
                <svg aria-hidden="true" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24">
                    <path fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="2"
                          d="M5 21V4h13l-2.5 4.5L18 13H5"/>
                </svg>
            </button>
        </article>
    );
}

