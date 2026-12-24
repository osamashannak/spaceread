import {type ReactNode, useEffect, useState} from "react";
import {NavLink} from "react-router-dom";
import {LoaderCircle, Search} from "lucide-react";
import {Button} from "@/components/ui/button";
import {Input} from "@/components/ui/input";
import {formatNumber} from "@/lib/format";
import {cn} from "@/lib/utils";
import styles from "./page.module.scss";

/** The frame of every page that scrolls normally. */
export function Page({title, description, actions, narrow, children}: {
    title: string;
    description?: ReactNode;
    actions?: ReactNode;
    narrow?: boolean;
    children: ReactNode;
}) {
    usePageTitle(title);
    return (
        <div className={cn(styles.page, narrow && styles.narrow)}>
            <header className={styles.header}>
                <div>
                    <h1>{title}</h1>
                    {description && <p>{description}</p>}
                </div>
                {actions && <div className={styles.actions}>{actions}</div>}
            </header>
            {children}
        </div>
    );
}

export function usePageTitle(title: string) {
    useEffect(() => {
        document.title = `${title} · SpaceRead Admin`;
    }, [title]);
}

/** Tabs that are pages of their own. */
export function LinkTabs({label, tabs}: { label: string; tabs: { to: string; label: string }[] }) {
    return (
        <nav aria-label={label} className={styles.tabs}>
            {tabs.map(tab => <NavLink className={styles.tab} end key={tab.to} to={tab.to}>{tab.label}</NavLink>)}
        </nav>
    );
}

/** Tabs that filter the list below them. */
export function FilterTabs<V extends string>({label, value, tabs, onValue}: {
    label: string;
    value: V;
    tabs: readonly { value: V; label: string; count?: number }[];
    onValue: (value: V) => void;
}) {
    return (
        <div aria-label={label} className={styles.tabs} role="group">
            {tabs.map(tab => (
                <button aria-pressed={tab.value === value} className={styles.tab} key={tab.value} type="button" onClick={() => onValue(tab.value)}>
                    {tab.label}{tab.count !== undefined && <span>{formatNumber(tab.count)}</span>}
                </button>
            ))}
        </div>
    );
}

export function Filters({children}: { children: ReactNode }) {
    return <div className={styles.filters}>{children}</div>;
}

/** Searches shortly after typing stops, or straight away on Enter. */
export function SearchBox({value, placeholder, onSearch}: { value: string; placeholder: string; onSearch: (value: string) => void }) {
    const [text, setText] = useState(value);
    useEffect(() => setText(value), [value]);
    useEffect(() => {
        if (text.trim() === value) return;
        const timer = window.setTimeout(() => onSearch(text.trim()), 400);
        return () => window.clearTimeout(timer);
    }, [onSearch, text, value]);

    return (
        <form className={styles.search} role="search" onSubmit={event => {
            event.preventDefault();
            onSearch(text.trim());
        }}>
            <Search aria-hidden="true" size={16}/>
            <Input aria-label={placeholder} dir="auto" placeholder={placeholder} type="search" value={text} onChange={event => setText(event.target.value)}/>
        </form>
    );
}

export function Empty({title, children, actions, alert}: { title: string; children?: ReactNode; actions?: ReactNode; alert?: boolean }) {
    return (
        <div className={styles.empty} role={alert ? "alert" : undefined}>
            <strong>{title}</strong>
            {children && <p>{children}</p>}
            {actions && <div className={styles.emptyActions}>{actions}</div>}
        </div>
    );
}

export function Loading({label = "Loading"}: { label?: string }) {
    return <div className={styles.loading} role="status"><Spinner size={24}/><span hidden>{label}</span></div>;
}

export function Spinner({size = 16}: { size?: number }) {
    return <LoaderCircle aria-hidden="true" className={styles.spin} size={size}/>;
}

export function ErrorNotice({children}: { children: ReactNode }) {
    return <p className={styles.notice} role="alert">{children}</p>;
}

export function LoadMore({loading, onClick}: { loading: boolean; onClick: () => void }) {
    return (
        <div className={styles.more}>
            <Button disabled={loading} type="button" variant="outline" onClick={onClick}>{loading && <Spinner/>} Show more</Button>
        </div>
    );
}

/** What a list shows while loading, after an error, or when it is empty. Null once there is something to show. */
export function ListState({list, empty}: { list: { status: "loading" | "ready" | "error"; error: string; items: unknown[]; reload: () => void }; empty: ReactNode }) {
    if (list.status === "error" && list.items.length === 0) {
        return <Empty alert actions={<Button type="button" variant="outline" onClick={list.reload}>Try again</Button>} title="This could not be loaded">{list.error}</Empty>;
    }
    if (list.items.length > 0) return null;
    return list.status === "loading" ? <Loading/> : empty;
}
