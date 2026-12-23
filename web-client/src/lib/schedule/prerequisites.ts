import {REMOVED_COURSES} from "./catalogs.ts";

/**
 * Courses that can be taken in the same semester as the ones they need, such as
 * a lab with its lecture. The class schedule calls most of these prerequisites
 * and has few of its own corequisites, but UAEU's course catalog lists them as
 * "Corequisites" or "Pre/Co". Only add what the catalog says, since many labs
 * do come after their lecture: https://www.uaeu.ac.ae/en/catalog/courses/
 *
 * Left out: internships taken together, LNG480 with its five corequisites, and
 * lectures that only the catalog ties to their lab, as the lab already says it.
 */
const COREQUISITES: Record<string, string[]> = {
    AERO315: ["MECH305"],
    AERO496: ["AERO411"],
    ARCH313: ["MECH305"],
    ARCH316: ["ARCH302"],
    ARCH320: ["ARCH316"],
    ARCH335: ["ARCH313", "ARCH326"],
    ARCH342: ["PHYS110", "PHYS140", "ARCH341"],
    ARCH345: ["CIVL345"],
    ARCH425: ["CIVL358"],
    ARCH430: ["ARCH345"],
    BIOC275: ["BIOC270"],
    BIOL114: ["BIOL105"],
    BION225: ["BION215"],
    BION275: ["BIOC270"],
    CENG210: ["CENG205"],
    CENG231: ["CENG201"],
    CENG315: ["CENG310"],
    CENG325: ["CENG324"],
    CENG329: ["CENG328"],
    CENG341: ["CENG340"],
    CHEM175: ["CHEM111"],
    CHEM245: ["CHEM241"],
    CHEM345: ["CHEM242"],
    CHEM356: ["CHEM351"],
    CHEM418: ["CHEM356"],
    CHME320: ["CHME300"],
    CHME330: ["CHME300", "PETE290"],
    CHME357: ["CHEM282"],
    CHME411: ["CHEM351"],
    CHME415: ["CHME413"],
    CHME417: ["CHME411"],
    CHME528: ["CHME508"],
    CHME561: ["CHME421"],
    CHME564: ["CHME390"],
    CIVL310: ["MECH305"],
    CIVL335: ["CIVL220", "CIVL200"],
    CIVL340: ["MECH305"],
    CIVL360: ["CHEM270"],
    CIVL361: ["MECH305"],
    CIVL362: ["CIVL361"],
    CIVL365: ["CIVL360", "CIVL361", "CIVL362"],
    CIVL417: ["CIVL365"],
    CIVL433: ["CIVL335"],
    CIVL442: ["CIVL365"],
    CIVL445: ["GENG315"],
    CIVL585: ["CIVL365", "CIVL375"],
    CSBP121: ["CSBP119"],
    CSBP221: ["CSBP319"],
    CURR425: ["CURR465"],
    CURR465: ["CURR425"],
    ECOM402: ["ECOM422"],
    ECOM432: ["ECOM360"],
    ECOM442: ["ECOM432"],
    ECOM461: ["ECOM451"],
    ELEC310: ["ELEC305"],
    ELEC345: ["ELEC335"],
    ELEC375: ["ELEC370"],
    ELEC395: ["ELEC375"],
    ELEC433: ["ELEC431"],
    ELEC481: ["ELEC411"],
    FINC210: ["ACCT111"],
    GENG220: ["PHYS135"],
    GEOL500: ["GEOL499"],
    ISEC324: ["ISEC322"],
    ISEC415: ["ISEC412"],
    ISEC423: ["ISEC413"],
    ITBP321: ["CSBP340"],
    LNG250: ["LNG100"],
    LNG489: ["LNG331", "LNG341"],
    MATH495: ["MATH500"],
    MATH500: ["MATH495"],
    MECH306: ["MECH305"],
    MECH348: ["MECH340"],
    MECH395: ["MECH306"],
    MECH426: ["MECH411"],
    MECH430: ["MECH426"],
    MECH440: ["MECH433"],
    MECH522: ["ELEC372"],
    MECH550: ["MECH340"],
    MECH585: ["MECH306"],
    NUTR321: ["NUTR320", "CHEM283"],
    NUTR331: ["NUTR330"],
    NUTR352: ["NUTR330", "NUTR331"],
    NUTR372: ["NUTR371"],
    NUTR378: ["NUTR377"],
    NUTR404: ["NUTR403"],
    NUTR446: ["NUTR489"],
    NUTR482: ["NUTR375"],
    NUTR485: ["NUTR484"],
    NUTR487: ["NUTR486"],
    NUTR489: ["NUTR488"],
    NUTR492: ["NUTR489"],
    PETE305: ["GENG220"],
    PETE308: ["CHME330", "CHME390"],
    PETE422: ["MATH140"],
    PETE512: ["PETE419"],
    PETE520: ["PETE519"],
    PETE542: ["PETE419"],
    PHED408: ["PHED409"],
    PHED409: ["PHED408"],
    PHYS135: ["PHYS105"],
    PHYS140: ["PHYS110"],
    PHYS205: ["PHYS235"],
    PHYS210: ["PHYS220", "PHYS250"],
    PHYS313: ["PHYS220"],
    PHYS494: ["PHYS500"],
    PHYS500: ["PHYS494"],
    PSYC203: ["PSYC100"],
    PSYC307: ["PSYC206"],
    PSYC318: ["PSYC200"],
    SLP246: ["SLP106"],
    SOC404: ["SOC403"],
    SPED464: ["SPED444"],
    SWK251: ["SWK250"],
    SWK351: ["SWK350"],
    SWK361: ["SWK360"],
    SWK466: ["SWK465"],
    SWK470: ["SWK485"],
    VMED315: ["VMED111", "VMED125"],
    VMED422: ["VMED110", "VMED345"],
    VMED570: ["VMED540"],
};

/** Corequisites where the catalog asks for any one, but the class schedule lists them all. */
const EITHER_COREQUISITE: Record<string, string[]> = {
    GBUS301: ["GBUS460", "ENTR415"],
    NUTR443: ["NUTR375", "NUTR378"],
    STAT488: ["STAT480", "STAT482"],
};

const coursesIn = (expression = ""): string[] => expression.match(/[A-Z]+\d+[A-Z]?/g) ?? [];

/**
 * The courses to take in the same semester, unless they were passed before.
 * Some courses and their labs each list the other as a prerequisite.
 */
export function corequisitesOf(tag: string, {prerequisites, corequisites}: Requirements, passed: ReadonlySet<string>): string[] {
    const listed: string[] = corequisites ?? [];
    const mentioned = coursesIn(prerequisites);
    const all = new Set([...(COREQUISITES[tag] ?? []), ...listed, ...mentioned.filter((other) => COREQUISITES[other]?.includes(tag))]);
    const either = EITHER_COREQUISITE[tag] ?? [];
    const extra = either.some((other) => passed.has(other)) ? either : either.slice(1);
    const needed = Array.from(all).filter((other) => !passed.has(other) && !extra.includes(other));
    // Another course can count instead, as in "CHME300 or PETE290".
    for (const other of [...needed].reverse()) {
        const rest = needed.filter((course) => course !== other);
        const missing = (extra: string[]) => missingPrerequisites(prerequisites, new Set([...passed, ...extra])).length;
        if (mentioned.includes(other) && !listed.includes(other) && missing(rest) <= missing(needed)) {
            needed.splice(needed.indexOf(other), 1);
        }
    }
    return needed;
}

interface Requirements {
    prerequisites?: string;
    corequisites?: string[];
}

/**
 * Finds what is missing from a prerequisite expression such as
 * "(MATH105|MATH115)&PHYS105". Each entry is a list of courses where any one is
 * enough. Requirements that can't be checked, written "?", count as met, and so
 * do courses that don't exist anymore.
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
        return token === undefined || token === "?" || REMOVED_COURSES.has(token) || passed.has(token) ? null : [[token]];
    };
    return parseAny() ?? [];
}
