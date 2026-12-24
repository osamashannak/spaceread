import {Link} from "react-router-dom";
import styles from "../styles/components/planner_link.module.scss";
import CalendarIcon from "./calendar_icon.tsx";
import {PLANNER_OPEN} from "../lib/features.ts";
import {plannerLink} from "../lib/planner_page.ts";

/** Leads UAEU students from the search pages to the schedule planner. */
export default function PlannerLink() {
    return PLANNER_OPEN && (
        <Link className={styles.link} {...plannerLink}>
            <CalendarIcon/>
            <span>Plan your next semester</span>
            <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor"
                 strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                <path d="m9 5 7 7-7 7"/>
            </svg>
        </Link>
    );
}
