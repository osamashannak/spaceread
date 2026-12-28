import {useMemo, useState} from "react";
import {Check, RefreshCw} from "lucide-react";
import {CourseFileLinks} from "@/components/admin/course_file_links";
import {PanelFrame} from "@/components/details/details_panel";
import {DecisionHistory} from "@/components/details/history";
import {Section, detailsStyles as styles} from "@/components/details/parts";
import {Decision} from "@/components/details/review_details";
import {useLoaded} from "@/components/details/use_loaded";
import {Identity, SentFrom, StatusBadge} from "@/components/review/review_parts";
import {Button} from "@/components/ui/button";
import {useToast} from "@/components/ui/toast";
import {useAdminData} from "@/layouts/admin_data";
import {type AdminCourseFileSummary, getAdminCourseFile, rescanCourseFile, setCourseFileVisibility} from "@/lib/admin_api";
import {announce, useChanges} from "@/lib/changes";
import {sortFileReasons} from "@/lib/file_decisions";
import {fileReportReasonLabel} from "@/lib/file_reports";
import {count, errorMessage, formatBytes, formatDate, formatDateTime} from "@/lib/format";
import {fileStatus, scanLabels} from "@/lib/labels";

export function FileDetails({id}: { id: string }) {
    const {data: file, setData, error, reload} = useLoaded(async signal => (await getAdminCourseFile(id, signal)).file);
    useChanges(change => {
        if (change.kind === "file" && change.file.id === id) setData(change.file);
    });
    if (!file) return <PanelFrame state={{error, reload}} title="File"/>;

    const {scan, open_reports: reports = [], action_history: history = []} = file;
    return (
        <>
            <PanelFrame identities subtitle={file.course_name === file.course_tag ? file.course_tag : `${file.course_tag} · ${file.course_name}`} title={file.name}>
                <div className={styles.lead}>
                    <div className={styles.badges}>
                        <StatusBadge status={fileStatus(file)}/>
                        <StatusBadge status={scanLabels[scan.status]}/>
                    </div>
                    <p className={styles.hint}>
                        {formatBytes(file.size)} · Uploaded {formatDate(file.created_at)} · {count(file.download_count, "download")}
                        {scan.duplicate_count > 0 && ` · ${count(scan.duplicate_count, "identical upload")}`}
                    </p>
                    {file.erased_at
                        ? <p className={styles.hint}>Erased {formatDate(file.erased_at)}, a year after the decision. The same file is still recognized if it is uploaded again.</p>
                        : <div className={styles.buttons}><CourseFileLinks file={file}/></div>}
                </div>
                {reports.length > 0 && (
                    <Section title="Reported by students" total={reports.length}>
                        <ul className={styles.findings}>
                            {reports.map((report, index) => <li key={report.created_at + index}><strong>{fileReportReasonLabel(report.reason)}</strong>{report.details && <p dir="auto">{report.details}</p>}<SentFrom author={report}/></li>)}
                        </ul>
                    </Section>
                )}
                <Section title="Malware scan"><Scan file={file}/></Section>
                {!file.erased_at && <Section title="Uploaded by"><Identity author={file}/></Section>}
                {file.moderation_note && <Section title="Note"><p dir="auto">{file.moderation_note}</p></Section>}
                {history.length > 0 && <Section title="Earlier decisions"><DecisionHistory actions={history}/></Section>}
                <p className={styles.hint}>File ID {file.id}</p>
            </PanelFrame>
            {!file.deleted_at && !file.erased_at && <FileDecision file={file}/>}
        </>
    );
}

function FileDecision({file}: { file: AdminCourseFileSummary }) {
    const toast = useToast();
    const {reasons} = useAdminData();
    const sorted = useMemo(() => sortFileReasons(reasons), [reasons]);
    const reported = Boolean(file.open_reports?.length);
    const canApprove = !file.visible || reported;

    async function decide(visible: boolean, reasonCode?: string) {
        const response = await setCourseFileVisibility(file.id, {visible, reason_code: reasonCode});
        announce({kind: "file", file: response.file});
        toast(!visible ? "File rejected" : file.visible ? "File kept public" : "File is public now");
    }

    if (canApprove && file.scan.status !== "clean" && file.reviewed && !file.visible) return null;
    return (
        <Decision canHide={file.visible || !file.reviewed} hideLabel={file.visible ? "Hide" : "Reject"} reasons={sorted} onHide={code => decide(false, code)}>
            {run => (
                <>
                    {canApprove && file.scan.status === "clean" && <Button type="button" onClick={() => run(() => decide(true))}><Check size={16}/> {file.visible ? "Keep public" : "Approve"}</Button>}
                    {!file.visible && file.scan.status !== "clean" && <span className={styles.hint}>It can be approved once it passes the scan.</span>}
                </>
            )}
        </Decision>
    );
}

function Scan({file}: { file: AdminCourseFileSummary }) {
    const toast = useToast();
    const [busy, setBusy] = useState(false);
    const {scan} = file;
    const rescan = () => {
        setBusy(true);
        rescanCourseFile(file.id)
            .then(response => {
                announce({kind: "file", file: response.file});
                toast("The file will be scanned again");
            })
            .catch((err: unknown) => toast(errorMessage(err)))
            .finally(() => setBusy(false));
    };

    return (
        <>
            {scan.status === "clean" && <p className={styles.hint}>No malware found{scan.scanned_at && ` on ${formatDateTime(scan.scanned_at)}`}.</p>}
            {scan.status === "pending" && <p className={styles.hint}>{file.deleted_at ? "It was deleted before it was scanned." : "In line for the next scan."}</p>}
            {scan.findings.length > 0 && (
                <ul className={styles.findings}>
                    {scan.findings.map((finding, index) => <li data-tone={finding.severity === "malicious" ? "danger" : undefined} key={finding.code + index}>{finding.message}</li>)}
                </ul>
            )}
            {scan.status === "error" && <ul className={styles.findings}><li>{scan.error ?? "The scan did not finish."}</li></ul>}
            {scan.status !== "pending" && !file.deleted_at && !file.erased_at && (
                <div><Button disabled={busy} size="sm" type="button" variant="outline" onClick={rescan}><RefreshCw size={15}/> Scan again</Button></div>
            )}
        </>
    );
}
