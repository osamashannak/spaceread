import CalendarIcon from "./calendar_icon.tsx";
import RowLink from "./row_link.tsx";
import {PLANNER_OPEN} from "../lib/features.ts";
import {plannerLink} from "../lib/planner_page.ts";
import styles from "../styles/pages/search_page.module.scss";

/** Leads UAEU students from the search pages to the schedule planner. */
export default function PlannerLink() {
    return PLANNER_OPEN && (
        <div className={styles.planner}>
            <RowLink icon={<CalendarIcon size={24}/>} {...plannerLink}>Plan your next semester</RowLink>
        </div>
    );
}
