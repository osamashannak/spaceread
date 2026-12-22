import {useState} from "react";
import {useDispatch} from "react-redux";
import styles from "../../styles/components/professor/review_list.module.scss";
import {SORT_BY, sortReviews} from "../../redux/slice/professor_slice.ts";
import PickerArrow from "./picker_arrow.tsx";

export default function SortReviews() {
    const [sort, setSort] = useState(SORT_BY.relevant);
    const dispatch = useDispatch();

    return (
        <div className={`${styles.chip} ${styles.picker} ${styles.sort}`}>
            <select aria-label="Sort by" value={sort} onChange={(event) => {
                const next = Number(event.target.value) as SORT_BY;
                setSort(next);
                dispatch(sortReviews(next));
            }}>
                <option value={SORT_BY.relevant}>Relevant</option>
                <option value={SORT_BY.newest}>Newest</option>
            </select>
            <PickerArrow/>
        </div>
    );
}
