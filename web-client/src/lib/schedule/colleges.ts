/** UAEU's colleges as students call them. */
export const COLLEGES = [
    {college: "business", name: "Business", emoji: "1f4bc"},
    {college: "computing", name: "IT", emoji: "1f4bb"},
    {college: "engineering", name: "Engineering", emoji: "2699"},
    {college: "science", name: "Science", emoji: "1f52c"},
    {college: "medicine", name: "Health", emoji: "1fa7a"},
    {college: "law", name: "Law", emoji: "2696"},
    {college: "humanities", name: "Humanities", emoji: "1f4da"},
    {college: "education", name: "Education", emoji: "1f34e"},
    {college: "agriculture", name: "Agriculture", emoji: "1f331"},
];

/** "Bachelor of Science in Physics" becomes "Physics", which is easier to scan in a list. */
export function shortDegreeName(name: string) {
    return name
        .replace(/^Bachelor of (?:Business Administration|Science|Arts|Education) in (?:the )?/, "")
        .replace(/^Bachelor of /, "")
        .replace(/^Doctor of /, "");
}
