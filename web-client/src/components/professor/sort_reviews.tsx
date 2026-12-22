import {useEffect, useState} from "react";
import styles from "../../styles/pages/professor.module.scss";
import {SORT_BY, sortReviews} from "../../redux/slice/professor_slice.ts";
import {useDispatch} from "react-redux";


export default function SortReviews() {

    const [sortHidden, setSortHidden] = useState(true);
    const [selectedSort, setSelectedSort] = useState(SORT_BY.relevant);
    const dispatch = useDispatch();
    const selectedSortLabel = selectedSort === SORT_BY.newest ? "Newest" : "Relevant";

    useEffect(() => {
        if (sortHidden) return;

        function onClickAway(event: MouseEvent) {
            if (!(event.target as HTMLElement).classList.contains(styles.sortButton)) {
                setSortHidden(true);
            }
        }

        window.addEventListener("click", onClickAway);

        return () => {
            window.removeEventListener("click", onClickAway);
        };
    }, [sortHidden]);


    return (
        <>
            <button type="button" className={styles.sortButton} aria-expanded={!sortHidden}
                 onClick={(event) => {
                     event.stopPropagation();
                     setSortHidden(!sortHidden)
                 }}>
                <span className={styles.sortIcon}>
                    <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24">
                        <path fill="currentColor"
                              d="M4 18h4c.55 0 1-.45 1-1s-.45-1-1-1H4c-.55 0-1 .45-1 1s.45 1 1 1zM3 7c0 .55.45 1 1 1h16c.55 0 1-.45 1-1s-.45-1-1-1H4c-.55 0-1 .45-1 1zm1 6h10c.55 0 1-.45 1-1s-.45-1-1-1H4c-.55 0-1 .45-1 1s.45 1 1 1z"/>
                    </svg>
                    <span className={styles.sortIconBackground}></span>
                </span>
                <span className={styles.sortButtonText}>
                    <span>Sort by</span>
                    <span className={styles.selectedSortLabel}>{selectedSortLabel}</span>
                </span>
            </button>
            <div className={sortHidden ? styles.hiddenSortByMenu : styles.sortByMenu}>
                <div className={styles.sortByMenuList}>
                    <button type="button" className={styles.sortByListItem}
                         onClick={() => {
                             setSelectedSort(SORT_BY.relevant);
                             dispatch(sortReviews(SORT_BY.relevant));
                             setSortHidden(true);
                         }}>
                        <span>Relevant</span>
                    </button>
                    <button type="button" className={styles.sortByListItem}
                         onClick={() => {
                             setSelectedSort(SORT_BY.newest);
                             dispatch(sortReviews(SORT_BY.newest));
                             setSortHidden(true);
                         }}>
                        <span>Newest</span>
                    </button>
                </div>
            </div>
        </>
    )

}
