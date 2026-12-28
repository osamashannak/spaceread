import dayjs from "dayjs";
import relativeTime from "dayjs/plugin/relativeTime";
import {type ReactNode, useEffect, useState} from "react";
import Skeleton from "react-loading-skeleton";
import {Link, Navigate} from "react-router-dom";
import {getUploads} from "../api/uploads.ts";
import {KeyIcon, LogOutIcon, TrashIcon, UploadIcon, WarningIcon} from "../components/account_icons.tsx";
import Avatar from "../components/avatar.tsx";
import UploadDeletionModal from "../components/modal/upload_deletion_modal.tsx";
import PageMetadata from "../components/page_metadata.tsx";
import {useModal} from "../context/modal.ts";
import {loginLink} from "../lib/login_redirect.ts";
import {useLogout} from "../lib/use_logout.ts";
import {useAppDispatch, useAppSelector} from "../redux/hooks.ts";
import {clearUser} from "../redux/slice/user_slice.ts";
import styles from "../styles/pages/account.module.scss";
import type {Upload} from "../typed/upload.ts";
import {formatBytes, getIconFromMIME, pluralize} from "../utils.ts";

dayjs.extend(relativeTime);

const groups: { status: Upload["status"], title: string, note?: string }[] = [
    {status: "in_review", title: "Waiting for review", note: "Files become public once a moderator approves them."},
    {status: "public", title: "Public"},
    {status: "not_published", title: "Not published", note: "A moderator decided not to make these files public."},
    {status: "duplicate", title: "Already shared", note: "The same file is already public in the course."},
];

/** Who is signed in, and everything they shared. */
export default function Account() {
    const {status, username, email} = useAppSelector(state => state.user);
    const {loggingOut, logout} = useLogout();

    if (status === "guest") return <Navigate to={loginLink("/account")} replace/>;

    return (
        <div className={styles.page}>
            <PageMetadata title="Your account · SpaceRead" description="See and delete the files you shared on SpaceRead." noIndex/>

            <section className={styles.panel}>
                <div className={styles.identity}>
                    <Avatar username={username} size={58}/>
                    {/* Kept out of Clarity's recordings. */}
                    <div data-clarity-mask="true">
                        <h1>{username || <Skeleton width={150}/>}</h1>
                        <p>{email || (status === "loading" && <Skeleton width={190}/>)}</p>
                    </div>
                </div>
                <div className={styles.actions}>
                    {/* That page has to load on its own to be left out of the reports, see main.tsx. */}
                    <Link reloadDocument to="/reset-password"><KeyIcon size={19}/>Change password</Link>
                    <button type="button" disabled={loggingOut || status === "loading"} onClick={logout}>
                        <LogOutIcon size={19}/>{loggingOut ? "Logging out" : "Log out"}
                    </button>
                </div>
            </section>

            <Uploads/>
        </div>
    );
}

function Uploads() {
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
    const downloads = uploads?.reduce((total, upload) => total + upload.download_count, 0) ?? 0;

    return (
        <section className={styles.uploads} aria-labelledby="uploads-heading" aria-busy={!uploads && !error}>
            <div className={styles.heading}>
                <h2 id="uploads-heading">My uploads</h2>
                {uploads && uploads.length > 0 && (
                    <span>
                        {uploads.length.toLocaleString()} {pluralize(uploads.length, "file")}
                        {downloads > 0 && ` · ${downloads.toLocaleString()} ${pluralize(downloads, "download")}`}
                    </span>
                )}
            </div>

            {error ? (
                <Message
                    icon={<WarningIcon/>}
                    title="Your uploads didn't load"
                    copy={error}
                    action={<button type="button" onClick={() => setRequestVersion(version => version + 1)}>Try again</button>}
                />
            ) : !uploads ? (
                <Placeholder/>
            ) : uploads.length === 0 ? (
                <Message
                    icon={<UploadIcon/>}
                    title="You haven't uploaded any files"
                    copy="Share your notes and summaries on a course's page. You'll see here when they're approved and how often they're downloaded."
                    action={<Link viewTransition to="/course">Find a course</Link>}
                />
            ) : groups.map(({status, title, note}) => {
                const files = uploads.filter(upload => upload.status === status);

                return files.length > 0 && (
                    <section key={status} className={styles.group} aria-labelledby={`uploads-${status}`}>
                        <h3 id={`uploads-${status}`} data-status={status}>{title}</h3>
                        {note && <p>{note}</p>}
                        <ul className={styles.list}>
                            {files.map(upload => <UploadRow key={upload.id} upload={upload} onDeleted={() => remove(upload.id)}/>)}
                        </ul>
                    </section>
                );
            })}
        </section>
    );
}

function UploadRow({upload, onDeleted}: { upload: Upload, onDeleted: () => void }) {
    const modal = useModal();
    const uploadedAt = dayjs(upload.created_at);

    return (
        <li>
            <span className={styles.tile}>{getIconFromMIME(upload.type)}</span>
            <div className={styles.details}>
                <div>
                    <strong dir="auto">{upload.name}</strong>
                    <p>
                        <Link viewTransition to={`/course/${upload.course_tag}`} title={upload.course_name}>{upload.course_tag}</Link>
                        {" · "}{formatBytes(upload.size)}{" · "}
                        <time dateTime={uploadedAt.toISOString()} title={uploadedAt.format("MMM D, YYYY h:mm A")}>{uploadedAt.fromNow()}</time>
                    </p>
                </div>
                {upload.status === "public" && (
                    <span className={styles.downloads}>
                        <strong>{upload.download_count.toLocaleString()}</strong> {pluralize(upload.download_count, "download")}
                    </span>
                )}
            </div>
            <button type="button" className={styles.delete} aria-label={`Delete ${upload.name}`} title="Delete"
                    aria-haspopup="dialog" onClick={() => modal.openModal(UploadDeletionModal, {upload, onDeleted})}>
                <TrashIcon size={20}/>
            </button>
        </li>
    );
}

function Message({icon, title, copy, action}: { icon: ReactNode, title: string, copy: string, action: ReactNode }) {
    return (
        <div className={styles.message}>
            <span className={styles.tile}>{icon}</span>
            <h3>{title}</h3>
            <p>{copy}</p>
            {action}
        </div>
    );
}

function Placeholder() {
    return (
        <div className={styles.group} aria-hidden="true">
            <h3><Skeleton width={120}/></h3>
            <ul className={styles.list}>
                {[180, 230, 150].map(width => (
                    <li key={width}>
                        <span className={styles.tile}/>
                        <div className={styles.details}>
                            <div>
                                <strong><Skeleton width={width}/></strong>
                                <p><Skeleton width={140}/></p>
                            </div>
                        </div>
                    </li>
                ))}
            </ul>
        </div>
    );
}
