import {type ReactNode, createContext, useCallback, useContext, useEffect, useMemo, useRef, useState} from "react";
import {useLocation} from "react-router-dom";
import {type AdminQueueCounts, type AdminReason, type AdminSessionResponse, getAdminQueueCounts, listAdminReasons} from "@/lib/admin_api";
import {useChanges} from "@/lib/changes";
import {readSaved, save} from "@/lib/saved";

const refreshEveryMs = 60_000;
const identitiesKey = "admin-show-identities";
// Both are shown again right after a refresh, until the new ones are here.
const countsKey = "admin-counts";
const reasonsKey = "admin-reasons";

type AdminData = {
    user: AdminSessionResponse["user"];
    counts: AdminQueueCounts | null;
    /** Every reason, including the ones that are turned off. */
    allReasons: AdminReason[];
    /** The reasons a decision can use. */
    reasons: AdminReason[];
    reloadReasons: () => void;
    reasonLabel: (code?: string) => string;
    /** Whether IP addresses and browser fingerprints are written out in full. */
    showIdentities: boolean;
    setShowIdentities: (show: boolean) => void;
};

const AdminDataContext = createContext<AdminData | null>(null);

export function useAdminData() {
    const data = useContext(AdminDataContext);
    if (!data) throw new Error("useAdminData must be used inside AdminDataProvider");
    return data;
}

/** What every page needs: who is signed in, how much is waiting, and the reasons for decisions. */
export function AdminDataProvider({user, children}: { user: AdminSessionResponse["user"]; children: ReactNode }) {
    const counts = useQueueCounts();
    const [allReasons, setAllReasons] = useState(() => readSaved<AdminReason[]>("tab", reasonsKey) ?? []);
    const [showIdentities, setShowIdentitiesState] = useState(() => Boolean(readSaved("device", identitiesKey)));

    const reloadReasons = useCallback(() => {
        listAdminReasons().then(({reasons}) => {
            save("tab", reasonsKey, reasons);
            setAllReasons(reasons);
        }).catch(() => undefined);
    }, []);
    useEffect(reloadReasons, [reloadReasons]);

    const setShowIdentities = useCallback((show: boolean) => {
        setShowIdentitiesState(show);
        save("device", identitiesKey, show ? 1 : null);
    }, []);

    const value = useMemo<AdminData>(() => ({
        user,
        counts,
        allReasons,
        reasons: allReasons.filter(reason => reason.active),
        reloadReasons,
        reasonLabel: code => allReasons.find(reason => reason.code === code)?.label ?? code ?? "",
        showIdentities,
        setShowIdentities,
    }), [allReasons, counts, reloadReasons, setShowIdentities, showIdentities, user]);

    return <AdminDataContext.Provider value={value}>{children}</AdminDataContext.Provider>;
}

/** Loaded again on every page, every minute, and shortly after each decision. */
function useQueueCounts() {
    const {pathname} = useLocation();
    const [counts, setCounts] = useState(() => readSaved<AdminQueueCounts>("tab", countsKey));
    const [version, setVersion] = useState(0);
    const timer = useRef(0);

    useChanges(() => {
        window.clearTimeout(timer.current);
        timer.current = window.setTimeout(() => setVersion(current => current + 1), 1200);
    });

    useEffect(() => {
        const controller = new AbortController();
        const load = () => {
            if (document.hidden) return;
            // The last known counts are better than none, so a failure changes nothing.
            getAdminQueueCounts(controller.signal).then(latest => {
                save("tab", countsKey, latest);
                setCounts(latest);
            }).catch(() => undefined);
        };
        load();
        const interval = window.setInterval(load, refreshEveryMs);
        return () => {
            window.clearInterval(interval);
            controller.abort();
        };
    }, [pathname, version]);

    useEffect(() => () => window.clearTimeout(timer.current), []);
    return counts;
}
