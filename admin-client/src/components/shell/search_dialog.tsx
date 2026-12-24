import {type KeyboardEvent, useEffect, useMemo, useRef, useState} from "react";
import {useNavigate} from "react-router-dom";
import {BookOpen, CircleUserRound, FileText, GraduationCap, type LucideIcon, MessageSquareText, MessagesSquare, MonitorSmartphone, Network, Search, UserRoundPlus} from "lucide-react";
import {navigation} from "@/components/shell/navigation";
import {type DetailsType, useDetails} from "@/components/details/details_context";
import {Badge} from "@/components/ui/badge";
import {Spinner} from "@/components/ui/page";
import {type AdminSearchResult, searchAdmin} from "@/lib/admin_api";
import {errorMessage} from "@/lib/format";
import styles from "./search_dialog.module.scss";

type Kind = AdminSearchResult["kind"];
type Option = { key: string; group: string; title: string; subtitle?: string; hidden?: boolean; icon: LucideIcon; open: () => void };

const kinds: Record<Kind, { group: string; icon: LucideIcon; details?: DetailsType }> = {
    professor: {group: "Professors", icon: GraduationCap, details: "professor"},
    course: {group: "Courses", icon: BookOpen},
    professor_request: {group: "Professor requests", icon: UserRoundPlus},
    course_file: {group: "Files", icon: FileText, details: "file"},
    review: {group: "Reviews", icon: MessageSquareText, details: "review"},
    reply: {group: "Replies", icon: MessagesSquare, details: "reply"},
    user: {group: "Accounts", icon: CircleUserRound, details: "user"},
    session: {group: "Visitors", icon: MonitorSmartphone, details: "session"},
    ip: {group: "IP addresses", icon: Network, details: "ip"},
};
const kindOrder = Object.keys(kinds) as Kind[];

/** Finds pages, and anything on SpaceRead by its name, text or ID. */
export function SearchDialog({onClose}: { onClose: () => void }) {
    const navigate = useNavigate();
    const details = useDetails();
    const dialogRef = useRef<HTMLDialogElement>(null);
    const listRef = useRef<HTMLDivElement>(null);
    const [query, setQuery] = useState("");
    const [found, setFound] = useState<{ query: string; results: AdminSearchResult[]; error?: string }>({query: "", results: []});
    const [selected, setSelected] = useState(0);
    const text = query.trim();
    const searching = text !== "" && found.query !== text;

    useEffect(() => {
        const dialog = dialogRef.current;
        dialog?.showModal();
        return () => dialog?.close();
    }, []);

    useEffect(() => {
        if (!text) return setFound({query: "", results: []});
        const controller = new AbortController();
        const timer = window.setTimeout(() => {
            searchAdmin(text, controller.signal)
                .then(({results}) => setFound({query: text, results}))
                .catch((err: unknown) => {
                    if (!controller.signal.aborted) setFound({query: text, results: [], error: errorMessage(err, "The search didn't work. Please try again.")});
                });
        }, 180);
        return () => {
            window.clearTimeout(timer);
            controller.abort();
        };
    }, [text]);

    const options = useMemo<Option[]>(() => {
        const words = text.toLowerCase();
        const pages = navigation.flatMap(section => section.items)
            .filter(item => !words || `${item.label} ${item.keywords ?? ""}`.toLowerCase().includes(words))
            .map(item => ({key: item.to, group: "Pages", title: item.label, icon: item.icon, open: () => navigate(item.to)}));
        const results = !text ? [] : [...found.results]
            .sort((a, b) => kindOrder.indexOf(a.kind) - kindOrder.indexOf(b.kind))
            .map(result => {
                const {group, icon, details: type} = kinds[result.kind];
                return {
                    // One professor is often requested many times.
                    key: result.kind === "professor_request" ? `${result.title}:${result.subtitle}` : `${result.kind}:${result.id}`, group, icon, title: result.title, subtitle: result.subtitle, hidden: result.hidden,
                    open: () => {
                        if (type) details.open(type, result.id);
                        else if (result.kind === "course") navigate(`/courses?search=${encodeURIComponent(result.id)}`);
                        else navigate(`/requests?search=${encodeURIComponent(result.id)}&tab=all`);
                    },
                };
            });
        const unique = [...new Map(results.map(option => [option.key, option])).values()];
        return words ? [...unique, ...pages] : pages;
    }, [details, found.results, navigate, text]);

    useEffect(() => setSelected(0), [text]);
    const current = Math.min(selected, options.length - 1);

    function choose(option?: Option) {
        if (!option) return;
        onClose();
        option.open();
    }

    function onKeyDown(event: KeyboardEvent) {
        if (event.nativeEvent.isComposing) return;
        if (event.key === "ArrowDown" || event.key === "ArrowUp") {
            event.preventDefault();
            const next = (current + (event.key === "ArrowDown" ? 1 : -1) + options.length) % Math.max(options.length, 1);
            setSelected(next);
            listRef.current?.querySelector(`[data-index="${next}"]`)?.scrollIntoView({block: "nearest"});
        } else if (event.key === "Enter") {
            event.preventDefault();
            // Results for the text before the last letter may still be on screen.
            if (!searching) choose(options[current]);
        } else if (event.key === "Escape") {
            // The browser would only empty the box and leave the search open.
            event.preventDefault();
            onClose();
        }
    }

    return (
        <dialog aria-label="Search" className={styles.dialog} ref={dialogRef} onCancel={event => {
            event.preventDefault();
            onClose();
        }} onMouseDown={event => event.target === dialogRef.current && onClose()}>
            <div className={styles.input}>
                {searching ? <Spinner size={18}/> : <Search aria-hidden="true" size={18}/>}
                <input
                    aria-activedescendant={options[current] ? `search-${current}` : undefined}
                    aria-controls="search-results"
                    aria-expanded="true"
                    aria-label="Search"
                    autoComplete="off"
                    autoFocus
                    dir="auto"
                    placeholder="Professor, course, file, review text, ID or IP address"
                    role="combobox"
                    spellCheck={false}
                    type="search"
                    value={query}
                    onChange={event => setQuery(event.target.value)}
                    onKeyDown={onKeyDown}
                />
            </div>
            <div className={styles.results} id="search-results" ref={listRef} role="listbox">
                {found.error && <p className={styles.message} role="alert">{found.error}</p>}
                {options.length === 0 && !searching && !found.error && <p className={styles.message}>Nothing found for “{text}”.</p>}
                {options.map((option, index) => (
                    <div key={option.key} role="presentation">
                        {option.group !== options[index - 1]?.group && <h3 role="presentation">{option.group}</h3>}
                        <div
                            aria-selected={index === current}
                            className={styles.result}
                            data-index={index}
                            id={`search-${index}`}
                            role="option"
                            onClick={() => choose(option)}
                            onMouseMove={() => index !== current && setSelected(index)}
                        >
                            <option.icon aria-hidden="true" size={18}/>
                            <div className={styles.text}>
                                <strong dir="auto">{option.title}</strong>
                                {option.subtitle && <span dir="auto">{option.subtitle}</span>}
                            </div>
                            {option.hidden && <Badge>Hidden</Badge>}
                        </div>
                    </div>
                ))}
            </div>
        </dialog>
    );
}
