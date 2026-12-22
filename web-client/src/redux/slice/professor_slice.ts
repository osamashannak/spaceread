import {createSlice, PayloadAction} from '@reduxjs/toolkit'
import {ProfessorAPI, ReviewAPI} from "../../typed/professor.ts";
import {RootState} from "../store.ts";
import {NO_FILTER, type ReviewFilter} from "../../lib/review_filters.ts";
import {savedPart} from "../../lib/saved_page.ts";


export enum SORT_BY {
    relevant,
    newest
}

interface ProfessorState {
    professor?: ProfessorAPI | null,
    sort: SORT_BY,
    filter: ReviewFilter,
}

const emptyState: ProfessorState = {
    professor: undefined,
    sort: SORT_BY.relevant,
    filter: NO_FILTER,
}

// The page as the reader left it, when this is a refresh.
const saved = savedPart<ProfessorState>("professor");

export function savedProfessor(email: string) {
    return saved?.professor?.email.toLowerCase() === email.toLowerCase() ? saved.professor : null;
}

// A refresh loads the reviews again, but keeps the order and filter the reader had chosen.
const initialState: ProfessorState = {...emptyState, ...saved, professor: undefined};

export function professorToSave({professor, sort, filter}: ProfessorState): ProfessorState | undefined {
    // Refreshed again before the reviews were back: what was saved the first time still counts.
    if (professor === undefined) return saved;
    if (professor === null) return undefined;

    return {
        sort,
        filter,
        professor: {
            ...professor,
            reviews: professor.reviews.map((review) => ({
                ...review,
                fadeIn: false,
                // A picture that was just attached only exists until the page closes.
                attachment: review.attachment?.url.startsWith("blob:") ? undefined : review.attachment
            }))
        }
    };
}

function sorted(reviews: ReviewAPI[], sort: SORT_BY) {
    return [...reviews].sort(sort === SORT_BY.newest
        ? (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
        : compareSortIndexDesc);
}

function compareSortIndexDesc(a: ReviewAPI, b: ReviewAPI) {
    const aIndex = parseSortIndex(a);
    const bIndex = parseSortIndex(b);

    if (aIndex === bIndex) {
        return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
    }

    return bIndex > aIndex ? 1 : -1;
}

function parseSortIndex(review: ReviewAPI) {
    if (review.sort_index) {
        try {
            return BigInt(review.sort_index);
        } catch {
            // Fall through to a stable local fallback for stale/mock payloads.
        }
    }

    return BigInt(new Date(review.created_at).getTime());
}


export const professorSlice = createSlice({
    name: 'professor',
    initialState,
    reducers: {
        setProfessor: (state, action: PayloadAction<ProfessorAPI | null>) => {
            const professor = action.payload;
            state.professor = professor && state.sort !== SORT_BY.relevant
                ? {...professor, reviews: sorted(professor.reviews, state.sort)}
                : professor;
        },
        clearProfessor: () => emptyState,
        setFilter: (state, action: PayloadAction<ReviewFilter>) => {
            state.filter = action.payload;
        },
        sortReviews: (state, action: PayloadAction<SORT_BY>) => {
            if (!state.professor) {
                return;
            }

            state.sort = action.payload;
            state.professor.reviews = sorted(state.professor.reviews, action.payload);
        },
        addReview: (state, action: PayloadAction<ReviewAPI>) => {
            if (!state.professor) {
                return;
            }

            state.professor.reviews = [action.payload, ...state.professor.reviews];
        },
        removeReview: (state, action: PayloadAction<string>) => {
            if (!state.professor) {
                return;
            }

            state.professor.reviews = state.professor.reviews.filter(review => review.id !== action.payload);
        },
        addReply: (state, action: PayloadAction<{ reviewId: string }>) => {
            if (!state.professor) {
                return;
            }

            const review = state.professor.reviews.find(review => review.id === action.payload.reviewId);

            if (!review) {
                return;
            }

            review.reply_count += 1;
        },
        removeReply: (state, action: PayloadAction<{ reviewId: string }>) => {
            if (!state.professor) {
                return;
            }

            const review = state.professor.reviews.find(review => review.id === action.payload.reviewId);

            if (!review) {
                return;
            }

            review.reply_count -= 1;
        },
        changeRepliesCount: (state, action: PayloadAction<{ reviewId: string, count: number }>) => {
            if (!state.professor) {
                return;
            }

            const review = state.professor.reviews.find(review => review.id === action.payload.reviewId);

            if (!review) {
                return;
            }

            review.reply_count = action.payload.count;
        }
    }
});

export const {
    setProfessor,
    clearProfessor,
    setFilter,
    sortReviews,
    addReview,
    removeReview,
    addReply,
    removeReply,
    changeRepliesCount
} = professorSlice.actions

export const selectProfessor = (state: RootState) => state.professor

export default professorSlice.reducer;
