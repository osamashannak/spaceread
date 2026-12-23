import {useCombobox} from "downshift";
import {type KeyboardEvent, startTransition, useContext, useEffect, useRef, useState} from "react";
import {useNavigate} from "react-router-dom";
import styles from "../styles/components/global/searchbox.module.scss";
import type {CourseItem, Item, ProfessorItem} from "../typed/searchbox.ts";
import {getCoursesList} from "../api/course.ts";
import {getProfessorsList} from "../api/professor.ts";
import {UniversityContext} from "../pages/professor_lookup.tsx";
import {glideFrom, type HeadingState} from "../lib/view_transition.ts";
import {createSearchIndex, searchPreparedIndex} from "../lib/search.ts";
import type {PreparedSearchIndex, SearchMode} from "../lib/search.ts";

interface LoadingItem {
    disabled: true;
    name: string;
}

type SearchBoxItem = Item | LoadingItem;

const LOADING_ITEM: LoadingItem = {
    disabled: true,
    name: "Loading...",
};
const PROFESSOR_CACHE_PREFIX = "professor:";
const COURSE_CACHE_KEY = "course";
const SEARCH_RESULTS_LIMIT = 5;
// Wait for a pause in typing before searching, so each keystroke paints right away.
const SEARCH_DEBOUNCE_MS = 120;

// Let the browser finish urgent work (painting, input) before building the index.
function waitForIdle() {
    return new Promise<void>((resolve) => {
        if (typeof window.requestIdleCallback === "function") {
            window.requestIdleCallback(() => resolve(), {timeout: 300});
        } else {
            window.setTimeout(resolve, 0);
        }
    });
}

function isLoadingItem(item: SearchBoxItem): item is LoadingItem {
    return "disabled" in item;
}

function isProfessorItem(item: SearchBoxItem): item is ProfessorItem {
    return "email" in item;
}

function isCourseItem(item: SearchBoxItem): item is CourseItem {
    return "tag" in item;
}

function isSupportedSearchMode(type: SearchBoxProps["type"]): type is SearchMode {
    return type === "professor" || type === "course";
}

type SearchBoxProps = {
    type: "professor" | "course" | "restaurant",
    placeholder?: string,
    autoFocus?: boolean,
    // Shown as an action when a search finds nothing; gets the query typed.
    onRequestMissing?: (query: string) => void,
};

export default function SearchBox(props: SearchBoxProps) {
    const {university} = useContext(UniversityContext);
    const searchMode = isSupportedSearchMode(props.type) ? props.type : null;
    const searchKey = searchMode === "course"
        ? COURSE_CACHE_KEY
        : searchMode === "professor" && university
            ? `${PROFESSOR_CACHE_PREFIX}${university}`
            : null;

    const [items, setItems] = useState<SearchBoxItem[]>([]);
    // The query the current items are final results for, so "no results" never shows mid-search.
    const [settledQuery, setSettledQuery] = useState<string | null>(null);
    const [loadFailed, setLoadFailed] = useState(false);
    const lastInputValue = useRef("");
    const inputRef = useRef<HTMLInputElement | null>(null);
    const searchCache = useRef(new Map<string, PreparedSearchIndex>());
    const pendingSearches = useRef(new Map<string, Promise<PreparedSearchIndex | undefined>>());
    const activeSearchId = useRef(0);
    const debounceTimer = useRef<number | undefined>(undefined);
    const menuRef = useRef<HTMLUListElement | null>(null);
    const isLeaving = useRef(false);
    const navigate = useNavigate();

    const ensureSearchIndex = async (activeSearchKey: string, activeSearchMode: SearchMode): Promise<PreparedSearchIndex | undefined> => {
        const cachedIndex = searchCache.current.get(activeSearchKey);

        if (cachedIndex) {
            return cachedIndex;
        }

        const pendingIndex = pendingSearches.current.get(activeSearchKey);

        if (pendingIndex) {
            return pendingIndex;
        }

        const loadSearchIndex = (async () => {
            const dataList = activeSearchMode === "course"
                ? await getCoursesList()
                : await getProfessorsList(activeSearchKey.slice(PROFESSOR_CACHE_PREFIX.length));

            if (!dataList) {
                return undefined;
            }

            await waitForIdle();

            const preparedIndex = createSearchIndex(dataList, activeSearchMode);
            searchCache.current.set(activeSearchKey, preparedIndex);

            return preparedIndex;
        })();

        pendingSearches.current.set(activeSearchKey, loadSearchIndex);

        try {
            return await loadSearchIndex;
        } finally {
            pendingSearches.current.delete(activeSearchKey);
        }
    };

    const cancelScheduledSearch = () => {
        window.clearTimeout(debounceTimer.current);
        debounceTimer.current = undefined;
    };

    const runSearch = async (): Promise<Item[]> => {
        if (!searchMode || !searchKey || !lastInputValue.current.trim()) {
            activeSearchId.current++;
            setItems([]);
            setSettledQuery(null);
            return [];
        }

        const searchId = ++activeSearchId.current;
        const searchIndex = await ensureSearchIndex(searchKey, searchMode);

        if (searchId !== activeSearchId.current) {
            return [];
        }

        const query = lastInputValue.current;

        if (!searchIndex || !query.trim()) {
            setLoadFailed(!searchIndex);
            setItems([]);
            setSettledQuery(query);
            return [];
        }

        const results = searchPreparedIndex(searchIndex, query, SEARCH_RESULTS_LIMIT);
        setLoadFailed(false);
        startTransition(() => {
            setItems(results);
            setSettledQuery(query);
        });
        return results;
    };

    const scheduleSearch = (nextInputValue?: string | null) => {
        lastInputValue.current = nextInputValue ?? "";
        cancelScheduledSearch();

        if (!searchMode || !searchKey || !lastInputValue.current.trim()) {
            activeSearchId.current++;
            setItems([]);
            setSettledQuery(null);
            return;
        }

        if (!searchCache.current.has(searchKey)) {
            setItems((current) => current.length === 1 && current[0] === LOADING_ITEM ? current : [LOADING_ITEM]);
        }

        debounceTimer.current = window.setTimeout(() => {
            debounceTimer.current = undefined;
            void runSearch();
        }, SEARCH_DEBOUNCE_MS);
    };

    const prefetchSearchIndex = () => {
        if (searchKey && searchMode) {
            void ensureSearchIndex(searchKey, searchMode);
        }
    };

    const openItem = (item: Item) => {
        // The list stays up until the next page replaces it, so the chosen name can glide into its heading.
        isLeaving.current = true;
        inputRef.current?.blur();

        const index = items.indexOf(item);
        glideFrom(menuRef.current?.querySelector<HTMLElement>(`[data-result="${index}"]`));

        const state: HeadingState = {heading: item.name};
        const path = isProfessorItem(item) ? `/professor/${item.email}` : `/course/${item.tag}`;
        navigate(path, {state, viewTransition: true});
    };

    const {
        inputValue,
        isOpen,
        closeMenu,
        getMenuProps,
        getInputProps,
        highlightedIndex,
        getItemProps,

    } = useCombobox<SearchBoxItem>({
        id: 'search-box',
        onInputValueChange({inputValue: nextInputValue}) {
            scheduleSearch(nextInputValue);
        },
        items,
        stateReducer(_state, {changes, type}) {
            const hasChosen = type === useCombobox.stateChangeTypes.ItemClick
                || (type === useCombobox.stateChangeTypes.InputKeyDownEnter && changes.selectedItem);
            return isLeaving.current || hasChosen ? {...changes, isOpen: true} : changes;
        },
        isItemDisabled(item: SearchBoxItem): boolean {
            return isLoadingItem(item);
        },
        itemToString(item) {
            return item ? item.name : "";
        },
        onSelectedItemChange: ({selectedItem: newSelectedItem}) => {
            if (!newSelectedItem || isLoadingItem(newSelectedItem)) {
                return;
            }

            openItem(newSelectedItem);
        }
    });

    useEffect(() => {
        cancelScheduledSearch();
        void runSearch();
    }, [searchKey]);

    useEffect(() => cancelScheduledSearch, []);

    useEffect(() => {
        if (props.autoFocus) {
            inputRef.current?.focus();
        }
    }, [props.autoFocus]);

    // Enter with nothing highlighted opens the best match, searching first if typing has not settled.
    const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
        if (event.key !== "Enter" || highlightedIndex >= 0 || !inputValue.trim()) {
            return;
        }

        event.preventDefault();
        (event.nativeEvent as typeof event.nativeEvent & {preventDownshiftDefault?: boolean}).preventDownshiftDefault = true;

        const query = lastInputValue.current;
        cancelScheduledSearch();

        void runSearch().then((results) => {
            if (results[0] && lastInputValue.current === query) {
                openItem(results[0]);
            }
        });
    };

    const trimmedInput = inputValue.trim();
    const showMenu = Boolean(isOpen && trimmedInput && items.length);
    const showEmpty = Boolean(
        isOpen
        && trimmedInput
        && !items.length
        && settledQuery !== null
        && settledQuery.trim() === trimmedInput
    );
    const pluralLabel = props.type === "course" ? "courses" : "professors";

    const requestMissing = () => {
        closeMenu();
        inputRef.current?.blur();
        props.onRequestMissing?.(trimmedInput);
    };

    return (
        <div className={styles.searchBox}>
            <input
                {...getInputProps({
                    className: styles.searchBar,
                    placeholder: props.placeholder ?? `Search for a ${props.type}...`,
                    ref: inputRef,
                    onFocus: prefetchSearchIndex,
                    onKeyDown: handleKeyDown,
                    "aria-label": props.placeholder ?? `Search for a ${props.type}`,
                })}
            />
            <svg className={styles.searchIcon} xmlns="http://www.w3.org/2000/svg" width="24" height="24"
                 viewBox="0 0 24 24">
                <path fill="currentColor"
                      d="m18.9 20.3l-5.6-5.6q-.75.6-1.725.95T9.5 16q-2.725 0-4.612-1.888T3 9.5q0-2.725 1.888-4.612T9.5 3q2.725 0 4.612 1.888T16 9.5q0 1.1-.35 2.075T14.7 13.3l5.625 5.625q.275.275.275.675t-.3.7q-.275.275-.7.275t-.7-.275ZM9.5 14q1.875 0 3.188-1.313T14 9.5q0-1.875-1.313-3.188T9.5 5Q7.625 5 6.312 6.313T5 9.5q0 1.875 1.313 3.188T9.5 14Z"/>
            </svg>


            <div className={styles.parentDataList}>
                <ul className={`${styles.datalist} ${showMenu ? "" : styles.hiddenDataList}`} {...getMenuProps({ref: menuRef})}>
                    {showMenu &&
                        items.map((element, index) => (
                            <li className={`${styles.datalistOption} ${highlightedIndex === index && ` ${styles.bgBlueOption}`}`}
                                style={isLoadingItem(element) ? {pointerEvents: "none"} : {}}
                                key={`${element.name}${index}`} {...getItemProps({
                                item: element,
                                index,
                            })} >
                                {isLoadingItem(element) && <span>{element.name}</span>}
                                {isCourseItem(element) &&
                                    <>
                                            <span>
                                                {element.tag}<br/>
                                            </span>
                                        <span className={styles.courseName} data-result={index}>{element.name}</span>
                                    </>
                                }
                                {isProfessorItem(element) &&
                                    <div className={styles.professorItem}>
                                        <span className={styles.professorName} data-result={index}>{element.name}</span>
                                        <span className={styles.email}>
                                                    {element.email}
                                                </span>
                                    </div>}
                            </li>
                        ))
                    }
                </ul>
                {showEmpty && (
                    <div className={styles.emptyResults} role="status">
                        <span>
                            {loadFailed
                                ? `Couldn't load the ${pluralLabel} list. Check your connection and try again.`
                                : <>No {pluralLabel} match “{trimmedInput}”.</>}
                        </span>
                        {!loadFailed && props.onRequestMissing && (
                            <button
                                type="button"
                                className={styles.emptyResultsAction}
                                onMouseDown={(event) => event.preventDefault()}
                                onClick={requestMissing}
                            >
                                Request to add them
                            </button>
                        )}
                    </div>
                )}
            </div>

        </div>
    )

}

