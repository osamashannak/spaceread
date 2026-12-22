import {useState} from "react";
import {useDispatch} from "react-redux";
import styles from "../../styles/components/professor/review_list.module.scss";
import {SORT_BY, sortReviews} from "../../redux/slice/professor_slice.ts";
import Dropdown from "../dropdown.tsx";

const SORT_OPTIONS = [
    {value: SORT_BY.relevant, name: "Relevant"},
    {value: SORT_BY.newest, name: "Newest"}
];

export default function SortReviews(props: { onSort?: () => void }) {
    const [sort, setSort] = useState(SORT_BY.relevant);
    const dispatch = useDispatch();

    return (
        <Dropdown label="Sort by" options={SORT_OPTIONS} value={sort} align="right"
                  buttonClassName={`${styles.chip} ${styles.sort}`}
                  onChange={(next) => {
                      setSort(next);
                      props.onSort?.();
                      dispatch(sortReviews(next));
                  }}>
            {(button, list) => <div className={styles.sortControl}>{button}{list}</div>}
        </Dropdown>
    );
}
