import dayjs from "dayjs";
import relativeTime from "dayjs/plugin/relativeTime";
import {type ReactNode, useEffect, useState} from "react";
import Skeleton from "react-loading-skeleton";
import {Link} from "react-router-dom";
import {getUploads} from "../api/uploads.ts";
import UploadDeletionModal from "../components/modal/upload_deletion_modal.tsx";
import PageMetadata from "../components/page_metadata.tsx";
import {useModal} from "../context/modal.ts";
import {loginLink} from "../lib/login_redirect.ts";
import {useAppDispatch, useAppSelector} from "../redux/hooks.ts";
import {clearUser} from "../redux/slice/user_slice.ts";
import styles from "../styles/pages/uploads.module.scss";
import type {Upload} from "../typed/upload.ts";
import {formatBytes, getIconFromMIME, pluralize} from "../utils.ts";

dayjs.extend(relativeTime);

const statuses: Record<Upload["status"], { label: string, explanation?: string }> = {
    public: {label: "Public"},
    in_review: {label: "Waiting for review", explanation: "It becomes public once a moderator approves it."},
    duplicate: {label: "Already shared", explanation: "The same file is already public in this course."},
    not_published: {label: "Not published", explanation: "A moderator decided not to make this file public."},
};

export default function Uploads() {
    const dispatch = useAppDispatch();
    const userStatus = useAppSelector(state => state.user.status);
    const [uploads, setUploads] = useState<Upload[]>();
    const [error, setError] = useState("");
    const [requestVersion, setRequestVersion] = useState(0);

    useEffect(() => {
        if (userStatus !== "authenticated") return;

        let active = true;
        setUploads(undefined);
        setError("");

        getUploads().then((result) => {
            if (!active) return;

            if (result.ok) {
                setUploads(result.data);
            } else if (result.status === 401) {
                dispatch(clearUser());
            } else {
                setError(result.message);
            }
        });

        return () => {
            active = false;
        };
    }, [dispatch, requestVersion, userStatus]);

    const remove = (id: string) => setUploads(current => current?.filter(upload => upload.id !== id));

    return (
        <div className={styles.uploadsPage}>
            <PageMetadata title="My uploads · SpaceRead" description="See and delete the files you shared on SpaceRead." noIndex/>
            <h1>My uploads</h1>

            {userStatus === "guest" ? (
                <Message
                    title="Sign in to manage your uploads"
                    copy="You'll see which of your files are public or waiting for review, and you can delete them. Files you already uploaded from this browser are added to your account."
                    action={<Link className={styles.mainAction} to={loginLink("/uploads")}>Sign in or create an account</Link>}
                />
            ) : error ? (
                <Message
                    title="Your uploads didn't load"
                    copy={error}
                    action={<button type="button" className={styles.mainAction} onClick={() => setRequestVersion(version => version + 1)}>Try again</button>}
                />
            ) : !uploads ? (
                <Placeholder/>
            ) : uploads.length === 0 ? (
                <Message
                    title="You haven't uploaded any files"
                    copy="Open a course to share your notes and summaries. They'll show up here."
                    action={<Link className={styles.mainAction} viewTransition to="/course">Find a course</Link>}
                />
            ) : (
                <ul className={styles.list}>
                    {uploads.map(upload => <UploadRow key={upload.id} upload={upload} onDeleted={() => remove(upload.id)}/>)}
                </ul>
            )}
        </div>
    );
}

function UploadRow({upload, onDeleted}: { upload: Upload, onDeleted: () => void }) {
    const modal = useModal();
    const uploadedAt = dayjs(upload.created_at);
    const status = statuses[upload.status];

    return (
        <li className={styles.upload}>
            <span className={styles.icon}>{getIconFromMIME(upload.type)}</span>
            <div className={styles.details}>
                <h2 dir="auto">{upload.name}</h2>
                <p className={styles.meta}>
                    <Link viewTransition to={`/course/${upload.course_tag}`} title={upload.course_name}>{upload.course_tag}</Link>
                    <span>{formatBytes(upload.size)}</span>
                    <time dateTime={uploadedAt.toISOString()} title={uploadedAt.format("MMM D, YYYY h:mm A")}>{uploadedAt.fromNow()}</time>
                </p>
                <p className={styles.status} data-status={upload.status}>
                    <strong>{status.label}</strong>
                    {upload.status === "public"
                        ? <span>{upload.download_count.toLocaleString()} {pluralize(upload.download_count, "download")}</span>
                        : <span>{status.explanation}</span>}
                </p>
            </div>
            <button type="button" className={styles.deleteButton} aria-label={`Delete ${upload.name}`} title="Delete"
                    aria-haspopup="dialog" onClick={() => modal.openModal(UploadDeletionModal, {upload, onDeleted})}>
                <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"
                     strokeLinecap="round" strokeLinejoin="round">
                    <path d="M4 7h16M10 11v6m4-6v6M6 7l1 12a1.5 1.5 0 0 0 1.5 1.5h7A1.5 1.5 0 0 0 17 19l1-12M9 7V4.5h6V7"/>
                </svg>
            </button>
        </li>
    );
}

function Message({title, copy, action}: { title: string, copy: string, action: ReactNode }) {
    return (
        <section className={styles.message}>
            <h2>{title}</h2>
            <p>{copy}</p>
            {action}
        </section>
    );
}

function Placeholder() {
    return (
        <ul className={styles.list} aria-hidden="true">
            {[180, 240, 150].map(width => (
                <li key={width} className={styles.upload}>
                    <span className={styles.icon}/>
                    <div className={styles.details}>
                        <h2><Skeleton width={width}/></h2>
                        <p className={styles.meta}><Skeleton width={130}/></p>
                        <p className={styles.status}><Skeleton width={100}/></p>
                    </div>
                </li>
            ))}
        </ul>
    );
}
