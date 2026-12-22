import type {KeyboardEvent} from "react";
import styles from "../../styles/components/professor/review_form.module.scss";

const getStarLabel = (r: number) => {
    if (r <= 2) return "Bad";
    if (r <= 3) return "Okay";
    if (r <= 4) return "Good";
    return "Amazing";
};

const starFaces = ["😖", "😕", "😐", "😊", "🤩"];

const ratingOptions = [1, 2, 3, 4, 5];

function focusStar(option: number) {
    window.requestAnimationFrame(() => document.getElementById(`review-rating-${option}`)?.focus());
}

function StarIcon(props: { filled: boolean }) {
    return (
        <svg aria-hidden="true" viewBox="0 0 24 24" focusable="false">
            <path
                d="M12 17.27 18.18 21l-1.64-7.03L22 9.24l-7.19-.61L12 2 9.19 8.63 2 9.24l5.46 4.73L5.82 21z"
                fill={props.filled ? "currentColor" : "none"}
                stroke="currentColor"
                strokeLinejoin="round"
                strokeWidth="1.5"
            />
        </svg>
    );
}

// The "Rate this professor" stars. They are the whole review form until a star is chosen.
export default function ReviewStarInput(props: {
    value: number | undefined;
    onChange: (value: number) => void;
}) {
    const selectStar = (option: number) => {
        props.onChange(option);
        focusStar(option);
    };

    const handleKeyDown = (event: KeyboardEvent<HTMLButtonElement>, option: number) => {
        const count = ratingOptions.length;
        let next: number | undefined;

        if (event.key === "ArrowRight" || event.key === "ArrowUp") next = option % count + 1;
        if (event.key === "ArrowLeft" || event.key === "ArrowDown") next = (option + count - 2) % count + 1;
        if (event.key === "Home") next = 1;
        if (event.key === "End") next = count;
        if (next === undefined) return;

        event.preventDefault();
        selectStar(next);
    };

    return (
        <div className={styles.ratingRow} id="field-score">
            <h2 id="review-rating-title" className={styles.ratingTitle} aria-live="polite">
                {props.value
                    ? <span className={styles.ratingLabel}>
                        {getStarLabel(props.value)}{" "}
                        <span key={props.value} className={styles.ratingFace} aria-hidden="true">{starFaces[props.value - 1]}</span>
                    </span>
                    : "Rate this professor"}
            </h2>
            <div className={styles.starRatingGroup} role="radiogroup" aria-label="Rate this professor">
                {ratingOptions.map(option => {
                    const checked = props.value === option;
                    const filled = props.value ? option <= props.value : false;

                    return (
                        <button
                            key={option}
                            id={`review-rating-${option}`}
                            type="button"
                            role="radio"
                            aria-checked={checked}
                            aria-label={`${option} ${option === 1 ? "star" : "stars"}, ${getStarLabel(option)}`}
                            tabIndex={checked || (!props.value && option === 1) ? 0 : -1}
                            className={`${styles.starRatingButton} ${filled ? styles.starRatingButtonActive : ""}`}
                            onClick={() => props.onChange(option)}
                            onKeyDown={event => handleKeyDown(event, option)}
                        >
                            <StarIcon filled={filled}/>
                        </button>
                    );
                })}
            </div>
        </div>
    );
}
