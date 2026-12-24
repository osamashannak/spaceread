import {lazy, Suspense, useState} from "react";
import styles from "../styles/components/planner_page.module.scss";
import LoadingSuspense from "./loading_suspense.tsx";
import {importPlanner, loadedPlanner} from "../lib/planner_page.ts";
import {loadPlanner} from "../lib/schedule/storage.ts";

const LatePlanner = lazy(importPlanner);

/** Looks like the planner without its content, so nothing flashes when that arrives. */
export function PlannerOpening() {
    return (
        <div className={loadPlanner().step === "start" ? `${styles.opening} ${styles.start}` : styles.opening} data-wide>
            <LoadingSuspense/>
        </div>
    );
}

export default function PlannerPage() {
    const [Planner] = useState(loadedPlanner);
    return Planner ? <Planner/> : <Suspense fallback={<PlannerOpening/>}><LatePlanner/></Suspense>;
}
