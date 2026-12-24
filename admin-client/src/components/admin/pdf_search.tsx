import {type KeyboardEvent, type RefObject, useCallback, useEffect, useRef, useState} from "react";
import type {PDFDocumentProxy} from "pdfjs-dist";
import {ChevronDown, ChevronUp, X} from "lucide-react";
import {Button} from "@/components/ui/button";
import {Input} from "@/components/ui/input";
import {type PageText, type TextMatch, findMatches, readPdfText} from "@/lib/pdf_text";
import styles from "./pdf_search.module.scss";

export type PdfSearchResult = { pages: PageText[]; matches: TextMatch[]; index: number };

const nothing: PdfSearchResult = {pages: [], matches: [], index: 0};

/** Searches the open PDF. The pages are drawn as images, so the browser's own search can't. */
export function usePdfSearch(pdf: PDFDocumentProxy | null, currentPage: () => number) {
    const [open, setOpen] = useState(false);
    // Kept for the next file, to look for the same words again.
    const [query, setQuery] = useState("");
    const [pages, setPages] = useState<PageText[] | null>(null);
    const [result, setResult] = useState(nothing);
    const inputRef = useRef<HTMLInputElement>(null);

    useEffect(() => {
        setOpen(false);
        setPages(null);
    }, [pdf]);

    useEffect(() => {
        if (!pdf || !open || pages) return;
        let cancelled = false;
        void readPdfText(pdf, () => cancelled).then(read => {
            if (!cancelled) setPages(read);
        });
        return () => {
            cancelled = true;
        };
    }, [open, pages, pdf]);

    // Start from the page on screen, like a browser does.
    useEffect(() => {
        const matches = open && pages ? findMatches(pages, query) : [];
        if (!pages || matches.length === 0) return setResult(nothing);
        const page = currentPage();
        setResult({pages, matches, index: Math.max(matches.findIndex(match => match.page >= page), 0)});
    }, [currentPage, open, pages, query]);

    const show = useCallback(() => {
        setOpen(true);
        inputRef.current?.focus();
        inputRef.current?.select();
    }, []);
    const close = useCallback(() => setOpen(false), []);
    const step = useCallback((by: number) => setResult(current => {
        const count = current.matches.length;
        return count === 0 ? current : {...current, index: (current.index + by + count) % count};
    }), []);

    return {open, query, setQuery, pages, result, inputRef, show, close, step};
}

export function PdfSearchBar({query, pages, result, inputRef, onQuery, onStep, onClose}: {
    query: string;
    pages: PageText[] | null;
    result: PdfSearchResult;
    inputRef: RefObject<HTMLInputElement | null>;
    onQuery: (query: string) => void;
    onStep: (by: number) => void;
    onClose: () => void;
}) {
    useEffect(() => {
        inputRef.current?.focus();
        inputRef.current?.select();
    }, [inputRef]);

    const onKeyDown = (event: KeyboardEvent) => {
        // Enter also confirms a word in some input methods.
        if (event.nativeEvent.isComposing) return;
        if (event.key === "Enter") onStep(event.shiftKey ? -1 : 1);
        else if (event.key === "Escape") onClose();
        else return;
        event.preventDefault();
    };

    const none = result.matches.length === 0;
    return (
        // Clicking a button keeps the cursor in the box, so typing can't press the review shortcuts.
        <div className={styles.bar} role="search" onMouseDown={event => event.target !== inputRef.current && event.preventDefault()}>
            <Input
                aria-label="Search in this file"
                autoComplete="off"
                className={styles.input}
                dir="auto"
                placeholder="Search in this file"
                ref={inputRef}
                spellCheck={false}
                value={query}
                onChange={event => onQuery(event.target.value)}
                onKeyDown={onKeyDown}
            />
            <span aria-live="polite" className={styles.status}>{searchStatus(query, pages, result)}</span>
            <Button aria-label="Previous match" disabled={none} size="icon" title="Previous match (Shift+Enter)" type="button" variant="ghost" onClick={() => onStep(-1)}><ChevronUp size={16}/></Button>
            <Button aria-label="Next match" disabled={none} size="icon" title="Next match (Enter)" type="button" variant="ghost" onClick={() => onStep(1)}><ChevronDown size={16}/></Button>
            <Button aria-label="Close search" size="icon" title="Close search (Esc)" type="button" variant="ghost" onClick={onClose}><X size={16}/></Button>
        </div>
    );
}

function searchStatus(query: string, pages: PageText[] | null, {matches, index}: PdfSearchResult) {
    if (!pages) return "Reading the file…";
    const unreadable = pages.filter(page => !page.text).length;
    if (unreadable === pages.length) return "No text to search. The pages may be scans or photos.";
    const parts = [];
    if (query.trim()) parts.push(matches.length > 0 ? `${index + 1} of ${matches.length}` : "No matches");
    // A scan could still contain the words, so don't let "No matches" sound final.
    if (unreadable > 0) parts.push(`${unreadable} ${unreadable === 1 ? "page has" : "pages have"} no text to search`);
    return parts.join(" · ");
}
