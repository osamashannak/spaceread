import {type ReactNode, createContext, useContext, useEffect, useRef, useState} from "react";
import {createPortal} from "react-dom";
import {ArrowLeft, Eye, EyeOff, X} from "lucide-react";
import {type DetailsTarget, useDetails} from "@/components/details/details_context";
import {FileDetails} from "@/components/details/file_details";
import {ProfessorDetails} from "@/components/details/professor_details";
import {ReplyDetails, ReviewDetails} from "@/components/details/review_details";
import {IpDetails, SessionDetails, UserDetails} from "@/components/details/visitor_details";
import {Button} from "@/components/ui/button";
import {Empty, Loading} from "@/components/ui/page";
import {useAdminData} from "@/layouts/admin_data";
import styles from "./details_panel.module.scss";

/** The side panel. It opens over any page, so nobody loses their place in a list. */
export function DetailsPanel({target}: { target: DetailsTarget }) {
    const {canGoBack, back, close} = useDetails();
    const panelRef = useRef<HTMLElement>(null);
    const [slot, setSlot] = useState<HTMLElement | null>(null);

    // Return the focus to whatever opened the panel.
    useEffect(() => {
        const opener = document.activeElement;
        panelRef.current?.focus();
        return () => {
            if (opener instanceof HTMLElement && opener.isConnected) opener.focus({preventScroll: true});
        };
    }, []);

    useEffect(() => {
        function onKeyDown(event: KeyboardEvent) {
            if (event.key !== "Escape" || event.defaultPrevented || document.querySelector("dialog[open]")) return;
            event.preventDefault();
            close();
        }
        window.addEventListener("keydown", onKeyDown);
        return () => window.removeEventListener("keydown", onKeyDown);
    }, [close]);

    return (
        <div className={styles.layer} data-details-panel>
            <div className={styles.backdrop} onClick={close}/>
            <aside aria-label="Details" className={styles.panel} ref={panelRef} role="dialog" tabIndex={-1}>
                <PanelContext.Provider value={{back: canGoBack ? back : undefined, close, slot}}>
                    <PanelContent key={`${target.type}:${target.id}`} target={target}/>
                </PanelContext.Provider>
                <div ref={setSlot}/>
            </aside>
        </div>
    );
}

function PanelContent({target: {type, id}}: { target: DetailsTarget }) {
    switch (type) {
    case "review": return <ReviewDetails id={id}/>;
    case "reply": return <ReplyDetails id={id}/>;
    case "file": return <FileDetails id={id}/>;
    case "professor": return <ProfessorDetails email={id}/>;
    case "session": return <SessionDetails id={id}/>;
    case "user": return <UserDetails id={id}/>;
    case "ip": return <IpDetails address={id}/>;
    }
}

const PanelContext = createContext<{ back?: () => void; close: () => void; slot: HTMLElement | null }>({close: () => undefined, slot: null});

/** The header and scrolling part of every kind of details. */
export function PanelFrame({title, subtitle, state, identities, actions, children}: {
    title: string;
    subtitle?: string;
    /** Shown instead of the content until something has loaded. */
    state?: { error: string; reload: () => void };
    /** Whether this shows addresses and fingerprints, which are masked until asked for. */
    identities?: boolean;
    actions?: ReactNode;
    children?: ReactNode;
}) {
    const {back, close} = useContext(PanelContext);
    const {showIdentities, setShowIdentities} = useAdminData();
    return (
        <>
            <header className={styles.header}>
                {back && <Button aria-label="Back" size="icon" type="button" variant="ghost" onClick={back}><ArrowLeft size={19}/></Button>}
                <div>
                    <h2 dir="auto">{title}</h2>
                    {subtitle && <p dir="auto">{subtitle}</p>}
                </div>
                {actions}
                {identities && (
                    <Button
                        aria-label={showIdentities ? "Hide full IP addresses" : "Show full IP addresses"}
                        size="icon"
                        title={showIdentities ? "Hide full IP addresses" : "Show full IP addresses"}
                        type="button"
                        variant="ghost"
                        onClick={() => setShowIdentities(!showIdentities)}
                    >
                        {showIdentities ? <EyeOff size={18}/> : <Eye size={18}/>}
                    </Button>
                )}
                <Button aria-label="Close" size="icon" type="button" variant="ghost" onClick={close}><X size={20}/></Button>
            </header>
            <div className={styles.body}>
                {!state ? children
                    : state.error ? <Empty alert actions={<Button type="button" variant="outline" onClick={state.reload}>Try again</Button>} title="This could not be loaded">{state.error}</Empty>
                    : <Loading boxes={5}/>}
            </div>
        </>
    );
}

/** The bar at the bottom of the panel, which stays in view while the rest scrolls. */
export function PanelDecision({children}: { children: ReactNode }) {
    const {slot} = useContext(PanelContext);
    return slot && createPortal(<div className={styles.decision}>{children}</div>, slot);
}
