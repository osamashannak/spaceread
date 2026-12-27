/** Professors whose page is a memorial: comments instead of reviews, and no rating shown anywhere on the site. */
export const MEMORIAL_PROFESSOR_EMAILS: readonly string[] = ["jawadh@uaeu.ac.ae"];

export function isMemorial(email: string | undefined) {
    return email !== undefined && MEMORIAL_PROFESSOR_EMAILS.includes(email.toLowerCase());
}
