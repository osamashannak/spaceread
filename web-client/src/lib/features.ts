/** Whether students can find and open the schedule planner. It's set in the .env files. */
export const PLANNER_OPEN = import.meta.env.VITE_SCHEDULE_PLANNER === "true";

/** Off on your computer, so testing doesn't count as visits or send error reports. index.html checks this too. */
export const IS_LIVE_SITE = import.meta.env.MODE === "production";
