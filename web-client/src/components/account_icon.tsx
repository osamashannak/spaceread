export function PersonIcon({filled}: { filled: boolean }) {
    return (
        <svg aria-hidden="true" width="28" height="28" viewBox="0 0 24 24" fill={filled ? "currentColor" : "none"}
             stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round">
            <circle cx="12" cy="8" r="4"/>
            <path d="M4 20.5c0-4 3.6-6.5 8-6.5s8 2.5 8 6.5z"/>
        </svg>
    );
}

export function UploadsIcon({filled}: { filled: boolean }) {
    return (
        <svg aria-hidden="true" width="28" height="28" viewBox="0 0 24 24" fill="none"
             stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round">
            <path d="M3 18V6a1.5 1.5 0 0 1 1.5-1.5h4.6l2.4 2.5h8A1.5 1.5 0 0 1 21 8.5V18a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 18z"
                  fill={filled ? "currentColor" : "none"}/>
            <path d="M12 16.5v-5.5m-2.3 2.2 2.3-2.3 2.3 2.3" stroke={filled ? "var(--color-surface-subtle)" : "currentColor"}/>
        </svg>
    );
}
