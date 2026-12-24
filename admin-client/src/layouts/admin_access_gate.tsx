import {useCallback, useEffect, useState, type ReactNode} from "react";
import {Button} from "@/components/ui/button";
import {Loading} from "@/components/ui/page";
import {AdminApiError, getAdminSession, type AdminSessionResponse} from "@/lib/admin_api";
import {adminAuthLostEvent, adminLoginUrl} from "@/lib/admin_auth";
import logo from "@/assets/logo.svg";
import styles from "./admin_access_gate.module.scss";

type GateState =
    | { status: "checking" }
    | { status: "ready"; session: AdminSessionResponse }
    | { status: "unauthenticated" }
    | { status: "forbidden" }
    | { status: "error"; message: string };

/** Shows the panel only to signed-in admins. The server checks this again on every request. */
export function AdminAccessGate({children}: { children: (user: AdminSessionResponse["user"]) => ReactNode }) {
    const [gate, setGate] = useState<GateState>({status: "checking"});

    const checkAccess = useCallback(async (signal?: AbortSignal) => {
        setGate({status: "checking"});

        try {
            const session = await getAdminSession(signal);
            setGate({status: "ready", session});
        } catch (error) {
            if (error instanceof DOMException && error.name === "AbortError") return;
            setGate(gateStateFromError(error));
        }
    }, []);

    useEffect(() => {
        const controller = new AbortController();
        void checkAccess(controller.signal);
        return () => controller.abort();
    }, [checkAccess]);

    useEffect(() => {
        const onAuthLost = (event: Event) => {
            const status = (event as CustomEvent<{ status?: number }>).detail?.status;
            setGate(status === 403 ? {status: "forbidden"} : {status: "unauthenticated"});
        };

        window.addEventListener(adminAuthLostEvent, onAuthLost);
        return () => window.removeEventListener(adminAuthLostEvent, onAuthLost);
    }, []);

    if (gate.status === "ready") return <>{children(gate.session.user)}</>;
    if (gate.status === "checking") return <div className={styles.checking}><Loading label="Checking access"/></div>;

    if (gate.status === "unauthenticated") {
        return <AccessScreen title="Sign in to continue" message="Use your SpaceRead admin account." action={<Button asChild><a href={adminLoginUrl()}>Sign in</a></Button>}/>;
    }
    if (gate.status === "forbidden") {
        return (
            <AccessScreen
                title="This account isn't an admin"
                message="Sign in with an admin account to open this page."
                action={<Button asChild><a href={adminLoginUrl()}>Use another account</a></Button>}
            />
        );
    }
    return <AccessScreen title="Couldn't check your access" message={gate.message} action={<Button type="button" onClick={() => void checkAccess()}>Try again</Button>}/>;
}

function AccessScreen({title, message, action}: { title: string; message: string; action: ReactNode }) {
    return (
        <main className={styles.screen}>
            <img alt="SpaceRead" src={logo}/>
            <h1>{title}</h1>
            <p>{message}</p>
            {action}
        </main>
    );
}

function gateStateFromError(error: unknown): GateState {
    if (error instanceof AdminApiError) {
        if (error.status === 401) return {status: "unauthenticated"};
        if (error.status === 403) return {status: "forbidden"};
        return {status: "error", message: error.message || "The server is not responding."};
    }

    if (error instanceof Error) return {status: "error", message: accessErrorMessage(error.message)};
    return {status: "error", message: "The server is not responding."};
}

function accessErrorMessage(message: string) {
    const normalized = message.trim().toLowerCase();
    if (!normalized || normalized === "failed to fetch" || normalized.includes("networkerror")) {
        return "The server could not be reached. Check your connection.";
    }
    return message;
}
