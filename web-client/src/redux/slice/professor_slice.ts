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

const initialState: ProfessorState = savedPart<ProfessorState>("professor") ?? emptyState;

// What a refresh starts from: the page as the reader left it, with nothing left to fade in again.
export function professorToSave({professor, sort, filter}: ProfessorState): ProfessorState | undefined {
    if (!professor) return undefined;

    return {
        sort,
        filter,
        professor: {
            ...professor,
            reviewed: professor.reviewed || professor.reviews.some((review) => review.self),
            reviews: professor.reviews.map((review) => ({
                ...review,
                fadeIn: false,
                arrived: false,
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
        setProfessor: (state, action) => {
            state.professor = action.payload
        },
        clearProfessor: () => emptyState,
        // Fresh data for a page that is already showing: keeps the reader's order, and marks what is new.
        refreshProfessor: (state, action: PayloadAction<ProfessorAPI>) => {
            const known = new Set(state.professor?.reviews.map((review) => review.id));
            const reviews = action.payload.reviews.map((review) => ({...review, arrived: !known.has(review.id)}));

            state.professor = {
                ...action.payload,
                reviews: state.sort === SORT_BY.relevant ? reviews : sorted(reviews, state.sort)
            };
        },
        setFilter: (state, action: PayloadAction<ReviewFilter>) => {
            state.filter = action.payload;
        },
        // The count shown is like_count without the reader's own vote, plus their current one (see
        // review_rating.tsx), so both have to change together.
        rateReview: (state, action: PayloadAction<{ reviewId: string, rated: "like" | "dislike" | null }>) => {
            const review = state.professor?.reviews.find((review) => review.id === action.payload.reviewId);
            if (!review) return;

            review.like_count += (action.payload.rated ? 1 : 0) - (review.rated ? 1 : 0);
            review.rated = action.payload.rated;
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
    refreshProfessor,
    setFilter,
    rateReview,
    sortReviews,
    addReview,
    removeReview,
    addReply,
    removeReply,
    changeRepliesCount
} = professorSlice.actions

export const selectProfessor = (state: RootState) => state.professor

export default professorSlice.reducer;
