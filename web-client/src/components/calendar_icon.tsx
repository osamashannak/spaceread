type CalendarIconProps = {
    filled?: boolean;
    size?: number;
};

/** Stands for the schedule planner. */
export default function CalendarIcon({filled = false, size = 28}: CalendarIconProps) {
    return (
        <svg xmlns="http://www.w3.org/2000/svg" aria-hidden="true" width={size} height={size} viewBox="0 0 24 24"
             fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
            <rect x="3.5" y="4.5" width="17" height="16" rx="2.5"/>
            <path d="M8 2.5v4M16 2.5v4M3.5 9.5h17"/>
            {filled
                ? <path fill="currentColor" stroke="none" d="M3.5 9.5h17V18a2.5 2.5 0 0 1-2.5 2.5H6A2.5 2.5 0 0 1 3.5 18Z"/>
                : <path d="M8 13.5h2.5v3.5H8zM14 13.5h2.5"/>}
        </svg>
    );
}
