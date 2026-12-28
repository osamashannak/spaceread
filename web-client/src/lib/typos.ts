/** Whether one character is different, missing or extra, or two next to each other are swapped. */
export function isOneTypoAway(a: string, b: string) {
    if (a.length < b.length) [a, b] = [b, a];
    if (a.length - b.length > 1) return false;

    let start = 0;
    while (start < b.length && a[start] === b[start]) start++;

    const restOfA = a.slice(start);
    const restOfB = b.slice(start);
    if (a.length > b.length) return restOfA.slice(1) === restOfB;
    return restOfA.slice(1) === restOfB.slice(1)
        || (restOfA[0] === restOfB[1] && restOfA[1] === restOfB[0] && restOfA.slice(2) === restOfB.slice(2));
}
