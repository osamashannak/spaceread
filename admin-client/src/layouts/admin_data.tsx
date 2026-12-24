import {type ReactNode, createContext, useCallback, useContext, useEffect, useMemo, useRef, useState} from "react";
import {useLocation} from "react-router-dom";
import {type AdminQueueCounts, type AdminReason, type AdminSessionResponse, getAdminQueueCounts, listAdminReasons} from "@/lib/admin_api";
import {useChanges} from "@/lib/changes";

const refreshEveryMs = 60_000;
const identitiesKey = "admin-show-identities";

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
    const [allReasons, setAllReasons] = useState<AdminReason[]>([]);
    const [showIdentities, setShowIdentitiesState] = useState(() => readFlag(identitiesKey));

    const reloadReasons = useCallback(() => {
        listAdminReasons().then(response => setAllReasons(response.reasons)).catch(() => undefined);
    }, []);
    useEffect(reloadReasons, [reloadReasons]);

    const setShowIdentities = useCallback((show: boolean) => {
        setShowIdentitiesState(show);
        try {
            if (show) localStorage.setItem(identitiesKey, "1"); else localStorage.removeItem(identitiesKey);
        } catch {
            // Storage can be blocked; the choice then lasts until the page is closed.
        }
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
    const [counts, setCounts] = useState<AdminQueueCounts | null>(null);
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
            getAdminQueueCounts(controller.signal).then(setCounts).catch(() => undefined);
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

function readFlag(key: string) {
    try {
        return localStorage.getItem(key) === "1";
    } catch {
        return false;
    }
}
