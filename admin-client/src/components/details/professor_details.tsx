import {type FormEvent, useState} from "react";
import {GitMerge, X} from "lucide-react";
import {useDetails} from "@/components/details/details_context";
import {PanelFrame} from "@/components/details/details_panel";
import {DecisionHistory} from "@/components/details/history";
import {Section, detailsStyles as styles} from "@/components/details/parts";
import {ProfessorPicker} from "@/components/details/professor_picker";
import {SiteLink} from "@/components/details/review_details";
import {useLoaded} from "@/components/details/use_loaded";
import {Badge} from "@/components/ui/badge";
import {Button} from "@/components/ui/button";
import {Dialog} from "@/components/ui/dialog";
import {Input} from "@/components/ui/input";
import {ErrorNotice, Spinner} from "@/components/ui/page";
import {Select} from "@/components/ui/select";
import {Textarea} from "@/components/ui/textarea";
import {useToast} from "@/components/ui/toast";
import {useAdminData} from "@/layouts/admin_data";
import {type AdminCatalogProfessor, type AdminCatalogProfessorDetail, getAdminCatalogProfessor, mergeAdminCatalogProfessor, updateAdminCatalogProfessor} from "@/lib/admin_api";
import {announce} from "@/lib/changes";
import {count, errorMessage, formatNumber} from "@/lib/format";
import {cn} from "@/lib/utils";

export function ProfessorDetails({email}: { email: string }) {
    const {data: professor, setData, error, reload} = useLoaded(async signal => (await getAdminCatalogProfessor(email, signal)).professor);
    if (!professor) return <PanelFrame state={{error, reload}} title="Professor"/>;
    return (
        <PanelFrame actions={<SiteLink email={email}/>} subtitle={professor.email} title={professor.name}>
            {!professor.visible && <div className={styles.badges}><Badge variant="danger">Hidden from the site</Badge></div>}
            <div className={styles.numbers}>
                <div><strong>{formatNumber(professor.visible_review_count)}</strong><span>public of {count(professor.review_count, "review")}</span></div>
                <div><strong>{formatNumber(professor.views_last_30_days)}</strong><span>views in 30 days</span></div>
                <div><strong>{formatNumber(professor.views)}</strong><span>views in total</span></div>
            </div>
            <EditForm professor={professor} onSaved={setData}/>
            <Merge professor={professor}/>
            {professor.action_history.length > 0 && <Section title="Earlier changes"><DecisionHistory actions={professor.action_history}/></Section>}
        </PanelFrame>
    );
}

function draftOf(professor: AdminCatalogProfessorDetail) {
    return {
        name: professor.name,
        university: professor.university,
        college: professor.college,
        aliases: professor.aliases.join("\n"),
        courses: professor.courses.map(course => course.tag),
        visible: professor.visible,
        reason: "",
    };
}

function EditForm({professor, onSaved}: { professor: AdminCatalogProfessorDetail; onSaved: (professor: AdminCatalogProfessorDetail) => void }) {
    const {reasons} = useAdminData();
    const toast = useToast();
    const [draft, setDraft] = useState(() => draftOf(professor));
    const [course, setCourse] = useState("");
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");
    const hiding = professor.visible && !draft.visible;
    const changed = JSON.stringify(draft) !== JSON.stringify(draftOf(professor));
    const patch = (changes: Partial<typeof draft>) => setDraft(current => ({...current, ...changes}));

    function addCourse() {
        const tag = course.replace(/\s/g, "").toUpperCase();
        if (tag && !draft.courses.includes(tag)) patch({courses: [...draft.courses, tag]});
        setCourse("");
    }

    async function save(event: FormEvent) {
        event.preventDefault();
        setBusy(true);
        setError("");
        try {
            const {professor: saved} = await updateAdminCatalogProfessor(professor.email, {
                name: draft.name.trim(),
                university: draft.university.trim(),
                college: draft.college.trim(),
                aliases: draft.aliases.split("\n").map(alias => alias.trim()).filter(Boolean),
                course_tags: draft.courses,
                visible: draft.visible,
                reason_code: hiding ? draft.reason || undefined : undefined,
            });
            onSaved(saved);
            setDraft(draftOf(saved));
            announce({kind: "professor", email: saved.email, professor: saved});
            toast("Professor saved");
        } catch (err) {
            setError(errorMessage(err));
        } finally {
            setBusy(false);
        }
    }

    return (
        <Section title="Details">
            <form className={styles.form} onSubmit={event => void save(event)}>
                <label className={styles.field}>Name<Input dir="auto" maxLength={200} required value={draft.name} onChange={event => patch({name: event.target.value})}/></label>
                <label className={cn(styles.field, styles.half)}>University<Input maxLength={200} required value={draft.university} onChange={event => patch({university: event.target.value})}/></label>
                <label className={cn(styles.field, styles.half)}>College<Input maxLength={200} required value={draft.college} onChange={event => patch({college: event.target.value})}/></label>
                <label className={styles.field}>
                    Other names
                    <Textarea dir="auto" rows={2} value={draft.aliases} onChange={event => patch({aliases: event.target.value})}/>
                    <small>One on each line. Students can search by them too.</small>
                </label>
                <div className={styles.field}>
                    <label htmlFor="add-course">Courses</label>
                    {draft.courses.length > 0 && (
                        <ul className={styles.chips}>
                            {draft.courses.map(tag => (
                                <li key={tag}>{tag}<button aria-label={`Remove ${tag}`} type="button" onClick={() => patch({courses: draft.courses.filter(item => item !== tag)})}><X size={14}/></button></li>
                            ))}
                        </ul>
                    )}
                    <div className={styles.inline}>
                        <Input id="add-course" placeholder="Course code, such as CSBP219" value={course} onChange={event => setCourse(event.target.value)} onKeyDown={event => {
                            if (event.key !== "Enter" || !course.trim()) return;
                            event.preventDefault();
                            addCourse();
                        }}/>
                        <Button disabled={!course.trim()} type="button" variant="outline" onClick={addCourse}>Add</Button>
                    </div>
                </div>
                <label className={styles.check}><input checked={draft.visible} type="checkbox" onChange={event => patch({visible: event.target.checked})}/> Show on the site</label>
                {hiding && (
                    <label className={styles.field}>Why hide it?
                        <Select options={[{value: "", label: "No reason"}, ...reasons.map(reason => ({value: reason.code, label: reason.label}))]} value={draft.reason} onValue={reason => patch({reason})}/>
                    </label>
                )}
                {error && <ErrorNotice>{error}</ErrorNotice>}
                <div className={styles.buttons}>
                    <Button disabled={busy || !changed} type="submit">{busy && <Spinner/>} Save</Button>
                    {changed && <Button disabled={busy} type="button" variant="ghost" onClick={() => setDraft(draftOf(professor))}>Discard changes</Button>}
                </div>
            </form>
        </Section>
    );
}

function Merge({professor}: { professor: AdminCatalogProfessorDetail }) {
    const {open} = useDetails();
    const toast = useToast();
    const [target, setTarget] = useState<AdminCatalogProfessor | null>(null);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");

    async function merge() {
        if (!target) return;
        setBusy(true);
        setError("");
        try {
            const response = await mergeAdminCatalogProfessor(professor.email, {target_email: target.email});
            announce({kind: "professor", email: professor.email, professor: null});
            announce({kind: "professor", email: target.email, professor: response.professor});
            setTarget(null);
            toast(`Merged, ${count(response.moved_review_count, "review")} moved`);
            open("professor", target.email);
        } catch (err) {
            setError(errorMessage(err));
            setBusy(false);
        }
    }

    return (
        <Section title="Listed twice?">
            <p className={styles.hint}>Find the other listing to move everything there and delete this one.</p>
            <ProfessorPicker exclude={professor.email} placeholder="Find the professor to keep" onPick={setTarget}/>
            {target && (
                <Dialog
                    actions={(
                        <>
                            <Button disabled={busy} type="button" variant="ghost" onClick={() => setTarget(null)}>Cancel</Button>
                            <Button disabled={busy} type="button" variant="destructive" onClick={() => void merge()}>{busy ? <Spinner/> : <GitMerge size={16}/>} Merge and delete</Button>
                        </>
                    )}
                    title="Merge these professors?"
                    onClose={() => !busy && setTarget(null)}
                >
                    <p><strong dir="auto">{professor.name}</strong> ({professor.email}) will be deleted. Its {count(professor.review_count, "review")}, courses and views move to <strong dir="auto">{target.name}</strong> ({target.email}).</p>
                    <p>This can’t be undone.</p>
                    {error && <ErrorNotice>{error}</ErrorNotice>}
                </Dialog>
            )}
        </Section>
    );
}
