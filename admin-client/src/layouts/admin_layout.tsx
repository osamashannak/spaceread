import {Outlet} from "react-router-dom";
import {AdminAccessGate} from "@/layouts/admin_access_gate";
import {AdminDataProvider} from "@/layouts/admin_data";
import {DetailsProvider, useDetails} from "@/components/details/details_context";
import {DetailsPanel} from "@/components/details/details_panel";
import {Shell} from "@/components/shell/shell";
import {ToastProvider} from "@/components/ui/toast";

export function AdminLayout() {
    return (
        <AdminAccessGate>
            {user => (
                <AdminDataProvider user={user}>
                    <ToastProvider>
                        <DetailsProvider>
                            <Workspace/>
                        </DetailsProvider>
                    </ToastProvider>
                </AdminDataProvider>
            )}
        </AdminAccessGate>
    );
}

function Workspace() {
    const {current} = useDetails();
    return (
        <>
            <Shell covered={current !== null}><Outlet/></Shell>
            {current && <DetailsPanel target={current}/>}
        </>
    );
}
