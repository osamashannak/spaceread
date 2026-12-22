/**
 * Labs with the lectures they go with in the same semester. The class schedule
 * calls most of these lectures prerequisites, but UAEU's course catalog lists
 * them as "Corequisites" or "Pre/Co". Not every lab is like that (CHEM115 comes
 * after its lecture), so only add labs that were looked up:
 * https://www.uaeu.ac.ae/en/catalog/courses/
 */
export const COREQUISITES: Record<string, string[]> = {
    BIOC275: ["BIOC270"],
    BIOL114: ["BIOL105"],
    CENG231: ["CENG201"],
    CENG325: ["CENG324"],
    CENG329: ["CENG328"],
    CENG341: ["CENG340"],
    CHEM175: ["CHEM111"],
    CHEM245: ["CHEM241"],
    CHEM345: ["CHEM242"],
    CHEM356: ["CHEM351"],
    CHME415: ["CHME413"],
    CHME528: ["CHME508"],
    CSBP121: ["CSBP119"],
    CSBP221: ["CSBP319"],
    ECOM402: ["ECOM422"],
    ECOM442: ["ECOM432"],
    ELEC310: ["ELEC305"],
    ELEC345: ["ELEC335"],
    ELEC375: ["ELEC370"],
    ELEC395: ["ELEC375"],
    ISEC324: ["ISEC322"],
    ISEC423: ["ISEC413"],
    ITBP321: ["CSBP340"],
    MECH348: ["MECH340"],
    MECH395: ["MECH306"],
    MECH430: ["MECH426"],
    MECH440: ["MECH433"],
    NUTR321: ["NUTR320", "CHEM283"],
    NUTR331: ["NUTR330"],
    NUTR378: ["NUTR377"],
    NUTR485: ["NUTR484"],
    NUTR487: ["NUTR486"],
    NUTR489: ["NUTR488"],
    PETE520: ["PETE519"],
    PHYS135: ["PHYS105"],
    PHYS140: ["PHYS110"],
    PHYS205: ["PHYS235"],
    PHYS210: ["PHYS220", "PHYS250"],
};

/** The labs that a lecture has to be taken with. Some lectures and labs each list the other as a prerequisite. */
export function requiredLabs(lecture: string, expression = ""): string[] {
    return (expression.match(/\w+/g) ?? []).filter((tag) => COREQUISITES[tag]?.includes(lecture));
}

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
