import type {ReactNode} from "react";

function Icon({size = 24, children}: { size?: number, children: ReactNode }) {
    return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"
             strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            {children}
        </svg>
    );
}

export function PersonIcon({size}: { size?: number }) {
    return <Icon size={size}><circle cx="12" cy="8" r="3.8"/><path d="M4.5 20c.6-3.6 3.7-6 7.5-6s6.9 2.4 7.5 6"/></Icon>;
}

export function KeyIcon({size}: { size?: number }) {
    return <Icon size={size}><circle cx="8" cy="15.5" r="4"/><path d="m11 12.5 8.5-8.5M16 7.5l3 3"/></Icon>;
}

export function LogOutIcon({size}: { size?: number }) {
    return <Icon size={size}><path d="M14 4H6.5A1.5 1.5 0 0 0 5 5.5v13A1.5 1.5 0 0 0 6.5 20H14M10 12h10m-3.5-3.5L20 12l-3.5 3.5"/></Icon>;
}

export function MailIcon({size}: { size?: number }) {
    return <Icon size={size}><rect x="3" y="5" width="18" height="14" rx="2.5"/><path d="m4 7.5 8 6 8-6"/></Icon>;
}

export function TrashIcon({size}: { size?: number }) {
    return <Icon size={size}><path d="M4 7h16M10 11v6m4-6v6M6 7l1 12a1.5 1.5 0 0 0 1.5 1.5h7A1.5 1.5 0 0 0 17 19l1-12M9 7V4.5h6V7"/></Icon>;
}

export function UploadIcon({size}: { size?: number }) {
    return <Icon size={size}><path d="M12 15.5V4.5M7.5 9 12 4.5 16.5 9M4.5 15.5v3A1.5 1.5 0 0 0 6 20h12a1.5 1.5 0 0 0 1.5-1.5v-3"/></Icon>;
}

export function WarningIcon({size}: { size?: number }) {
    return <Icon size={size}><path d="M12 4 2.8 19.5h18.4zM12 10v4.5M12 17v.01"/></Icon>;
}

export function EyeIcon({crossed}: { crossed: boolean }) {
    return (
        <Icon size={22}>
            <path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/>
            <circle cx="12" cy="12" r="2.8"/>
            {crossed && <path d="m4 20 16-16"/>}
        </Icon>
    );
}
