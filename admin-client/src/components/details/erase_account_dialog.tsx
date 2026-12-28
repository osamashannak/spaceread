import {useState} from "react";
import {Trash2} from "lucide-react";
import {useDetails} from "@/components/details/details_context";
import {Button} from "@/components/ui/button";
import {Dialog} from "@/components/ui/dialog";
import {ErrorNotice, Spinner} from "@/components/ui/page";
import {useToast} from "@/components/ui/toast";
import {type AdminUserAccount, eraseAdminUser} from "@/lib/admin_api";
import {announce} from "@/lib/changes";
import {errorMessage} from "@/lib/format";

/** Erases the account of a student who asked for it. */
export function EraseAccountDialog({user, onClose}: { user: AdminUserAccount; onClose: () => void }) {
    const toast = useToast();
    const {close} = useDetails();
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");

    async function erase() {
        setBusy(true);
        setError("");
        try {
            await eraseAdminUser(user.id);
            toast("Account erased");
            close();
            announce({kind: "other"});
        } catch (err) {
            setError(errorMessage(err));
            setBusy(false);
        }
    }

    return (
        <Dialog
            actions={(
                <>
                    <Button autoFocus disabled={busy} type="button" variant="ghost" onClick={onClose}>Cancel</Button>
                    <Button disabled={busy} type="button" variant="destructive" onClick={() => void erase()}>{busy ? <Spinner/> : <Trash2 size={16}/>} Erase</Button>
                </>
            )}
            title="Erase this account?"
            onClose={() => !busy && onClose()}
        >
            <p>The account of {user.email} will be erased with its sign-ins and notifications. This can’t be undone.</p>
            <p>Everything the student posted stays, without a link to the account. If they want posts removed too, hide those first.</p>
            {error && <ErrorNotice>{error}</ErrorNotice>}
        </Dialog>
    );
}
