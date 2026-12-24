import {useAdminData} from "@/layouts/admin_data";
import type {AdminModerationAction} from "@/lib/admin_api";
import {formatDateTime} from "@/lib/format";
import {describeAction, isUndo} from "@/lib/labels";
import styles from "./history.module.scss";

/** What admins decided about one thing, newest first. */
export function DecisionHistory({actions}: { actions: AdminModerationAction[] }) {
    const {reasonLabel} = useAdminData();
    return (
        <ul className={styles.history}>
            {actions.map(action => (
                <li key={action.id}>
                    <strong>{describeAction(action)}</strong>
                    <span>{formatDateTime(action.created_at)}{action.reason_code && ` · ${reasonLabel(action.reason_code)}`}</span>
                    {action.note && !isUndo(action) && <p dir="auto">{action.note}</p>}
                </li>
            ))}
        </ul>
    );
}
