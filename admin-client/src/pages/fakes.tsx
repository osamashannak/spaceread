import type {ReactNode} from "react";
import {Badge} from "@/components/ui/badge";
import {LinkTabs, Page} from "@/components/ui/page";
import {duration} from "@/lib/format";
import styles from "./fakes.module.scss";

export {styles as fakesStyles};

const tabs = [{to: "/fakes/votes", label: "Repeated votes"}, {to: "/fakes/reviews", label: "Repeated reviews"}];

/** How sure the match has to be. The server adds up the signs that two things came from one person. */
export const certainties = [{value: "10", label: "Very likely"}, {value: "5", label: "Likely"}, {value: "0", label: "Every match"}] as const;
export type Certainty = typeof certainties[number]["value"];

/** The server returns this many matches at most. */
export const maxPairs = 100;

export function FakesPage({description, children}: { description: string; children: ReactNode }) {
    return (
        <Page description={description} title="Suspected fakes">
            <LinkTabs label="Suspected fakes" tabs={tabs}/>
            {children}
        </Page>
    );
}

type Match = { same_ip: boolean; same_user_agent: boolean; same_thumbmark: boolean; same_creep: boolean; close_timing: boolean };

/** Why these look like one person, strongest first. */
export function Signals({pairs, spanSeconds, extra = []}: {
    pairs: (Match & { same_session?: boolean; same_user?: boolean; same_uaeu_ip?: boolean })[];
    spanSeconds: number;
    extra?: string[];
}) {
    const strong = [
        pairs.some(pair => pair.same_user) && "Same account",
        pairs.some(pair => pair.same_session) && "Same visitor",
        pairs.some(pair => pair.same_thumbmark || pair.same_creep) && "Same browser",
        pairs.some(pair => pair.same_ip && !pair.same_uaeu_ip) && "Same IP address",
    ].filter(label => label !== false);
    const weak = [
        // Many students share the campus network, so it proves little.
        pairs.some(pair => pair.same_ip && pair.same_uaeu_ip) && "Both on campus Wi-Fi",
        ...extra,
        pairs.some(pair => pair.same_user_agent) && "Same kind of device",
        pairs.some(pair => pair.close_timing) && `Within ${duration(Math.max(spanSeconds, 60))}`,
    ].filter(label => label !== false);
    return (
        <div className={styles.signals}>
            {strong.map(label => <Badge key={label} variant="danger">{label}</Badge>)}
            {weak.map(label => <Badge key={label}>{label}</Badge>)}
        </div>
    );
}
