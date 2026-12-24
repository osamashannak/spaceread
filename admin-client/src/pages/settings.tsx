import {type FormEvent, useState} from "react";
import {ArrowDown, ArrowUp, Plus} from "lucide-react";
import {Badge} from "@/components/ui/badge";
import {Button} from "@/components/ui/button";
import {Dialog} from "@/components/ui/dialog";
import {Input} from "@/components/ui/input";
import {listStyles} from "@/components/ui/list";
import {ErrorNotice, Page, Spinner} from "@/components/ui/page";
import {useToast} from "@/components/ui/toast";
import {useAdminData} from "@/layouts/admin_data";
import {type AdminReason, createAdminReason, updateAdminReason} from "@/lib/admin_api";
import {errorMessage} from "@/lib/format";
import {toggleTheme, useTheme} from "@/lib/theme";
import styles from "./settings.module.scss";

export function SettingsPage() {
    const {allReasons, reloadReasons, showIdentities, setShowIdentities} = useAdminData();
    const theme = useTheme();
    const toast = useToast();
    const [editing, setEditing] = useState<AdminReason | "new" | null>(null);
    const [busy, setBusy] = useState(false);
    const reasons = [...allReasons].sort((a, b) => Number(b.active) - Number(a.active) || a.sort_order - b.sort_order);
    const active = reasons.filter(reason => reason.active);

    /** Swaps the places of two reasons, which also swaps their number keys. */
    async function move(index: number, by: number) {
        const [reason, other] = [active[index], active[index + by]];
        setBusy(true);
        try {
            await updateAdminReason(reason.code, {...reason, sort_order: other.sort_order === reason.sort_order ? other.sort_order + by : other.sort_order});
            await updateAdminReason(other.code, {...other, sort_order: reason.sort_order});
        } catch (err) {
            toast(errorMessage(err));
        } finally {
            reloadReasons();
            setBusy(false);
        }
    }

    return (
        <Page narrow title="Settings">
            <section className={styles.section}>
                <h2>Reasons</h2>
                <p>You choose one of these when you hide or reject something. The number is the key that picks it when you review.</p>
                <ul className={styles.reasons}>
                    {reasons.map((reason, index) => (
                        <li className={styles.reason} data-off={!reason.active || undefined} key={reason.code}>
                            <span>{reason.active && index < 9 && index + 1}</span>
                            <div>{reason.label} {!reason.active && <Badge>Off</Badge>}</div>
                            {reason.active && (
                                <>
                                    <Button aria-label={`Move ${reason.label} up`} disabled={busy || index === 0} size="icon" type="button" variant="ghost" onClick={() => void move(index, -1)}><ArrowUp size={17}/></Button>
                                    <Button aria-label={`Move ${reason.label} down`} disabled={busy || index === active.length - 1} size="icon" type="button" variant="ghost" onClick={() => void move(index, 1)}><ArrowDown size={17}/></Button>
                                </>
                            )}
                            <Button size="sm" type="button" variant="outline" onClick={() => setEditing(reason)}>Edit</Button>
                        </li>
                    ))}
                </ul>
                <Button type="button" variant="outline" onClick={() => setEditing("new")}><Plus size={16}/> Add a reason</Button>
            </section>
            <section className={styles.section}>
                <h2>This browser</h2>
                <label className={styles.option}>
                    <span>Dark mode</span>
                    <input checked={theme === "dark"} className={listStyles.checkbox} type="checkbox" onChange={toggleTheme}/>
                </label>
                <label className={styles.option}>
                    <span>Show full IP addresses<small>They are shortened otherwise, in case someone can see your screen.</small></span>
                    <input checked={showIdentities} className={listStyles.checkbox} type="checkbox" onChange={event => setShowIdentities(event.target.checked)}/>
                </label>
            </section>
            {editing && <ReasonDialog reason={editing === "new" ? null : editing} onClose={() => setEditing(null)} onSaved={() => {
                setEditing(null);
                reloadReasons();
                toast("Reason saved");
            }}/>}
        </Page>
    );
}

function ReasonDialog({reason, onClose, onSaved}: { reason: AdminReason | null; onClose: () => void; onSaved: () => void }) {
    const [label, setLabel] = useState(reason?.label ?? "");
    const [active, setActive] = useState(reason?.active ?? true);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");

    async function save(event: FormEvent) {
        event.preventDefault();
        setBusy(true);
        setError("");
        try {
            if (reason) await updateAdminReason(reason.code, {...reason, label: label.trim(), active});
            else await createAdminReason({label: label.trim(), policy_area: "other"});
            onSaved();
        } catch (err) {
            setError(errorMessage(err));
            setBusy(false);
        }
    }

    return (
        <Dialog
            actions={(
                <>
                    <Button disabled={busy} type="button" variant="ghost" onClick={onClose}>Cancel</Button>
                    <Button disabled={busy || !label.trim()} form="reason" type="submit">{busy && <Spinner/>} {reason ? "Save" : "Add"}</Button>
                </>
            )}
            title={reason ? "Edit reason" : "Add a reason"}
            onClose={() => !busy && onClose()}
        >
            <form className={styles.form} id="reason" onSubmit={event => void save(event)}>
                <label>Name<Input autoFocus maxLength={80} required value={label} onChange={event => setLabel(event.target.value)}/></label>
            </form>
            {reason && (
                <label className={styles.option}>
                    <span>Offer this reason<small>Turning it off keeps it on past decisions.</small></span>
                    <input checked={active} className={listStyles.checkbox} type="checkbox" onChange={event => setActive(event.target.checked)}/>
                </label>
            )}
            {error && <ErrorNotice>{error}</ErrorNotice>}
        </Dialog>
    );
}
