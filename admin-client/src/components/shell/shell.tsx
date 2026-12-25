import {type ReactNode, useEffect, useLayoutEffect, useRef, useState} from "react";
import {Link, useLocation} from "react-router-dom";
import {Menu, Moon, Search, Sun, X} from "lucide-react";
import {type NavItem, navigation} from "@/components/shell/navigation";
import {SearchDialog} from "@/components/shell/search_dialog";
import {Button} from "@/components/ui/button";
import {Key} from "@/components/ui/key";
import {isCovered, isTyping} from "@/components/ui/dialog";
import {useAdminData} from "@/layouts/admin_data";
import {count, formatNumber} from "@/lib/format";
import {publicSiteUrl} from "@/lib/public_site";
import {keepScroll, keptScroll} from "@/lib/scroll_memory";
import {toggleTheme, useTheme} from "@/lib/theme";
import logo from "@/assets/logo.svg";
import styles from "./shell.module.scss";

const isMac = /Mac|iPhone|iPad/.test(navigator.platform);

export function Shell({covered, children}: { covered: boolean; children: ReactNode }) {
    const {pathname} = useLocation();
    const {user, counts} = useAdminData();
    const [menuOpen, setMenuOpen] = useState(false);
    const [searchOpen, setSearchOpen] = useState(false);
    const mainRef = useRef<HTMLElement>(null);
    const shownPath = useRef(pathname);
    const theme = useTheme();

    useLayoutEffect(() => {
        const main = mainRef.current!;
        main.scrollTop = keptScroll();
        const keep = () => keepScroll(main.scrollTop);
        window.addEventListener("pagehide", keep);
        return () => window.removeEventListener("pagehide", keep);
    }, []);

    useEffect(() => {
        if (shownPath.current === pathname) return;
        shownPath.current = pathname;
        setMenuOpen(false);
        mainRef.current?.scrollTo({top: 0, behavior: "instant"});
    }, [pathname]);

    useEffect(() => {
        function onKeyDown(event: KeyboardEvent) {
            const shortcut = (event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey && event.key.toLowerCase() === "k";
            const slash = event.key === "/" && !event.ctrlKey && !event.metaKey && !event.altKey && !isTyping(event.target);
            if (event.key === "Escape" && menuOpen) setMenuOpen(false);
            if ((!shortcut && !slash) || document.querySelector("dialog[open]") || (slash && isCovered())) return;
            event.preventDefault();
            setSearchOpen(true);
        }
        window.addEventListener("keydown", onKeyDown);
        return () => window.removeEventListener("keydown", onKeyDown);
    }, [menuOpen]);

    const brand = <Link className={styles.brand} to="/"><img alt="" src={logo}/>SpaceRead <span>Admin</span></Link>;
    const openSearch = () => {
        setMenuOpen(false);
        setSearchOpen(true);
    };

    return (
        <>
            <div className={styles.shell} inert={covered}>
                <a className={styles.skip} href="#main">Skip to the page</a>
                <div className={styles.topbar}>
                    <Button aria-expanded={menuOpen} aria-label="Open the menu" size="icon" type="button" variant="ghost" onClick={() => setMenuOpen(true)}><Menu size={20}/></Button>
                    {brand}
                    <Button aria-label="Search" size="icon" type="button" variant="ghost" onClick={openSearch}><Search size={19}/></Button>
                </div>

                {menuOpen && <div className={styles.backdrop} onClick={() => setMenuOpen(false)}/>}
                <div className={styles.sidebar} data-open={menuOpen || undefined}>
                    {brand}
                    <button className={styles.search} type="button" onClick={openSearch}>
                        <Search aria-hidden="true" size={16}/><span>Search</span><Key>{isMac ? "⌘ K" : "Ctrl K"}</Key>
                    </button>
                    <nav aria-label="Pages" className={styles.nav}>
                        {navigation.map((section, index) => (
                            <section key={section.label ?? index}>
                                {section.label && <h2>{section.label}</h2>}
                                <ul>
                                    {section.items.map(item => (
                                        <li key={item.to}>
                                            <Link aria-current={isCurrent(item, pathname) ? "page" : undefined} className={styles.link} to={item.to}>
                                                <item.icon aria-hidden="true" size={18}/>
                                                <span>{item.label}</span>
                                                {item.queue && counts && counts[item.queue] > 0 && (
                                                    <span aria-label={count(counts[item.queue], "decision") + " waiting"} className={styles.count}>{formatNumber(counts[item.queue])}</span>
                                                )}
                                            </Link>
                                        </li>
                                    ))}
                                </ul>
                            </section>
                        ))}
                    </nav>
                    <div className={styles.footer}>
                        <div className={styles.user}>
                            <strong>{user.username || user.email || "Admin"}</strong>
                            <a href={publicSiteUrl("/")} rel="noreferrer" target="_blank">Open SpaceRead</a>
                        </div>
                        <Button aria-label={theme === "dark" ? "Use light mode" : "Use dark mode"} size="icon" title={theme === "dark" ? "Use light mode" : "Use dark mode"} type="button" variant="ghost" onClick={toggleTheme}>
                            {theme === "dark" ? <Sun size={18}/> : <Moon size={18}/>}
                        </Button>
                        {menuOpen && <Button aria-label="Close the menu" size="icon" type="button" variant="ghost" onClick={() => setMenuOpen(false)}><X size={19}/></Button>}
                    </div>
                </div>

                <main className={styles.main} id="main" ref={mainRef} tabIndex={-1}>{children}</main>
            </div>
            {searchOpen && <SearchDialog onClose={() => setSearchOpen(false)}/>}
        </>
    );
}

function isCurrent(item: NavItem, pathname: string) {
    return item.section ? pathname.startsWith(item.section) : pathname === item.to;
}
