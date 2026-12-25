import {Link} from "react-router-dom";
import styles from "../styles/components/planner_link.module.scss";
import CalendarIcon from "./calendar_icon.tsx";
import ChevronIcon from "./chevron_icon.tsx";
import {PLANNER_OPEN} from "../lib/features.ts";
import {plannerLink} from "../lib/planner_page.ts";

/** Leads UAEU students from the search pages to the schedule planner. */
export default function PlannerLink() {
    return PLANNER_OPEN && (
        <Link className={styles.link} {...plannerLink}>
            <CalendarIcon size={24}/>
            <span>Plan your next semester</span>
            <ChevronIcon/>
        </Link>
    );
}
