import styles from "../../styles/components/professor/review.module.scss";
import {useEffect, useRef, useState} from "react";
import sortStyles from "../../styles/pages/professor.module.scss";
import {ReviewAPI} from "../../typed/professor.ts";
import {useModal} from "../../context/modal.ts";
import ReviewDeletionModal from "../modal/review_deletion_modal.tsx";
import ReportReviewModal from "../modal/report_review_modal.tsx";


export default function ReviewOptions(props: {
    review: ReviewAPI,
    // Missing when there is nothing to translate, or while it is being translated.
    onTranslate?: () => void,
    isTranslated?: boolean,
}) {

    const modal = useModal();
    const [showList, setShowList] = useState(false);
    const containerRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
        // Only listen while the menu is open: one listener per review on the page slowed every tap.
        if (!showList) return;

        function handleClickOutside(event: MouseEvent) {
            if (
                containerRef.current &&
                !containerRef.current.contains(event.target as Node)
            ) {
                setShowList(false);
            }
        }

        document.addEventListener("mousedown", handleClickOutside);

        return () => {
            document.removeEventListener("mousedown", handleClickOutside);
        };
    }, [showList]);

    return (
        <div ref={containerRef} className={styles.reviewRight}>
            <button type="button" className={styles.viewMoreButton} aria-label="More options" aria-expanded={showList} onClick={() => {
                setShowList(!showList)
            }}>
                <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24">
                    <g fill="currentColor">
                        <circle cx="6" cy="12" r="1.75"/>
                        <circle cx="12" cy="12" r="1.75"/>
                        <circle cx="18" cy="12" r="1.75"/>
                    </g>
                </svg>
                <span className={styles.iconBackground}></span>
            </button>
            {showList && <div className={sortStyles.sortByMenu}>
                <div className={sortStyles.sortByMenuList}>
                    {props.onTranslate && <button type="button" className={sortStyles.sortByListItem}
                         onClick={() => {
                             props.onTranslate?.();
                             setShowList(false);
                         }}>
                        <span>{props.isTranslated ? "Show original" : "Translate"}</span>
                    </button>}
                    <button type="button" className={sortStyles.sortByListItem}
                         onClick={() => {
                             modal.openModal(ReportReviewModal, {
                                 reviewId: props.review.id
                             });
                             setShowList(false);
                         }}>
                        <span>Report</span>
                    </button>
                    {props.review.self &&
                        <button type="button" className={sortStyles.sortByListItem}
                             onClick={() => {
                                 modal.openModal(ReviewDeletionModal, {
                                     reviewId: props.review.id
                                 });
                                 setShowList(false);
                             }}>
                            <span>Delete</span>
                        </button>
                    }
                </div>
            </div>}
        </div>

    )
}