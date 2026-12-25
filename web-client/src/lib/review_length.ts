export const MAX_REVIEW_LENGTH = 350;

/** Counts like the server, which cuts longer text off. Most emojis are 1 here, but 2 in `text.length`. */
export const reviewLength = (text: string) => [...text].length;

export const isReviewTooLong = (text: string) => reviewLength(text) > MAX_REVIEW_LENGTH;
