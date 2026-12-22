/**
 * Lectures that go with a lab in the same semester. The class schedule calls
 * them prerequisites, but UAEU's course catalog lists them as corequisites. Not
 * every lab is like that (CHEM115 comes after its lecture), so only add labs
 * that were looked up: https://www.uaeu.ac.ae/en/catalog/courses/
 */
export const COREQUISITES: Record<string, string[]> = {
    CHEM175: ["CHEM111"],
    PHYS135: ["PHYS105"],
    PHYS140: ["PHYS110"],
    PHYS205: ["PHYS235"],
    PHYS210: ["PHYS220", "PHYS250"],
};

/**
 * Finds what is missing from a prerequisite expression such as
 * "(MATH105|MATH115)&PHYS105". Each entry is a list of courses where any one is
 * enough. Requirements that can't be checked, written "?", count as met.
 */
export function missingPrerequisites(expression: string | undefined, passed: ReadonlySet<string>): string[][] {
    if (!expression) {
        return [];
    }
    const tokens = expression.match(/[()&|?]|\w+/g) ?? [];
    let position = 0;

    // Null means met. Otherwise, what is missing.
    type Result = string[][] | null;

    const parseAny = (): Result => {
        const options = [parseAll()];
        while (tokens[position] === "|") {
            position++;
            options.push(parseAll());
        }
        if (options.some((option) => option === null)) {
            return null;
        }
        const missing = options.filter((option) => option !== null);
        if (missing.length === 1) {
            return missing[0];
        }
        const single = missing.filter((option) => option.length === 1);
        // "A or (B and C)" is simplified to its easiest alternatives.
        return single.length ? [Array.from(new Set(single.flat(2)))] : missing[0];
    };
    const parseAll = (): Result => {
        const parts = [parseOne()];
        while (tokens[position] === "&") {
            position++;
            parts.push(parseOne());
        }
        const missing = parts.flatMap((part) => part ?? []);
        return missing.length ? missing : null;
    };
    const parseOne = (): Result => {
        const token = tokens[position++];
        if (token === "(") {
            const inner = parseAny();
            position++;
            return inner;
        }
        return token === undefined || token === "?" || passed.has(token) ? null : [[token]];
    };
    return parseAny() ?? [];
}
