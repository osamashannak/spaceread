import {useCallback, useEffect, useState, type ReactNode} from "react";
import {Button} from "@/components/ui/button";
import {Spinner} from "@/components/ui/page";
import {AdminApiError, getAdminSession, type AdminSessionResponse} from "@/lib/admin_api";
import {adminAuthLostEvent, adminLoginUrl} from "@/lib/admin_auth";
import {readSaved, save} from "@/lib/saved";
import logo from "@/assets/logo.svg";
import styles from "./admin_access_gate.module.scss";

type User = AdminSessionResponse["user"];
type GateState =
    | { status: "checking" }
    | { status: "ready"; user: User }
    | { status: "unauthenticated" }
    | { status: "forbidden" }
    | { status: "error"; message: string };

const userKey = "admin-user";

/**
 * Shows the panel only to signed-in admins. Whoever was signed in last sees it right away, while their
 * access is checked. There is nothing in it until then, because the server checks every request itself.
 */
export function AdminAccessGate({children}: { children: (user: User) => ReactNode }) {
    const [gate, setGate] = useState<GateState>(() => {
        const user = readSaved<User>("device", userKey);
        return user ? {status: "ready", user} : {status: "checking"};
    });

    const checkAccess = useCallback(async (signal?: AbortSignal) => {
        try {
            const {user} = await getAdminSession(signal);
            save("device", userKey, user);
            setGate({status: "ready", user});
        } catch (error) {
            if (error instanceof DOMException && error.name === "AbortError") return;
            const next = gateStateFromError(error);
            if (next.status !== "error") save("device", userKey, null);
            // Without a connection, the page that is open says so itself.
            setGate(current => current.status === "ready" && next.status === "error" ? current : next);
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
            save("device", userKey, null);
            setGate(status === 403 ? {status: "forbidden"} : {status: "unauthenticated"});
        };

        window.addEventListener(adminAuthLostEvent, onAuthLost);
        return () => window.removeEventListener(adminAuthLostEvent, onAuthLost);
    }, []);

    if (gate.status === "ready") return <>{children(gate.user)}</>;
    if (gate.status === "checking") return <div aria-label="Checking access" className={styles.checking} role="status"><Spinner size={24}/></div>;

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
    return <AccessScreen title="Couldn't check your access" message={gate.message} action={<Button type="button" onClick={() => {
        setGate({status: "checking"});
        void checkAccess();
    }}>Try again</Button>}/>;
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
