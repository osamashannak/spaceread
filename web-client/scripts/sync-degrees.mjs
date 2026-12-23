// Copies the course requirements of UAEU's undergraduate degrees from the public
// catalog into src/generated/degrees.json. Run `npm run sync-degrees` when the
// university publishes a new catalog, and review the difference before committing.
import { writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

const CATALOG = 'https://www.uaeu.ac.ae/en/catalog/undergraduate/programs/';
const OUTPUT = new URL('../src/generated/degrees.json', import.meta.url);

// Names the planner uses for colleges, in src/lib/schedule/eligibility.ts.
const COLLEGES = [
    [/agriculture/i, 'agriculture'],
    [/business/i, 'business'],
    [/education/i, 'education'],
    [/engineering/i, 'engineering'],
    [/humanities/i, 'humanities'],
    [/information technology|computing/i, 'computing'],
    [/law/i, 'law'],
    [/medicine/i, 'medicine'],
    [/science/i, 'science'],
];

export const collegeOf = (name) => COLLEGES.find(([pattern]) => pattern.test(name))?.[1];

const ENTITIES = { amp: '&', nbsp: ' ', quot: '"', apos: "'", lt: '<', gt: '>', rsquo: '’', lsquo: '‘', ndash: '–', mdash: '—', ldquo: '“', rdquo: '”' };

function text(html) {
    return html
        .replace(/<sup[^>]*>.*?<\/sup>/gs, '')
        .replace(/<[^>]+>/g, ' ')
        .replace(/&(?:#(\d+)|#x([\da-f]+)|(\w+));/gi, (entity, decimal, hex, name) =>
            name ? ENTITIES[name.toLowerCase()] ?? entity : String.fromCodePoint(decimal ? Number(decimal) : parseInt(hex, 16)))
        .replace(/\s+/g, ' ')
        .trim();
}

/** Lists the bachelor and doctor degrees on the catalog's index page. */
export function parseIndex(html) {
    const degrees = new Map();
    let college;
    for (const [, heading, slug, name] of html.matchAll(/<h2[^>]*>(.*?)<\/h2>|<a href="[^"]*\/undergraduate\/programs\/([\w-]+)\.shtml"[^>]*>(.*?)<\/a>/gs)) {
        if (heading !== undefined) {
            college = collegeOf(text(heading));
        } else if (college && /^(bachelor|doctor)-/.test(slug)) {
            degrees.set(slug, { id: slug, name: text(name), college });
        }
    }
    return [...degrees.values()];
}

// Hours are written as "(3 hours)", "(30 Cr. Hrs.)", "(Req. CH: 21)" and "(CH Req. 212)".
const HOURS = /\(\s*(\d+)\s*(?:hours?|cr\.? ?hrs?|ch)\b|\([^()\d]*\b(?:ch|req)\b[^()\d]*(\d+)/i;

const TYPOS = { Requirments: 'Requirements', Requiremens: 'Requirements', Supproting: 'Supporting', Compulsary: 'Compulsory', Intrenship: 'Internship', Coures: 'Courses', Elecitve: 'Elective' };

function heading(html) {
    const full = text(html).replace(/credit hours$/i, '').trim();
    const hours = full.match(HOURS);
    const title = full
        .replace(/\((\d+)\)/, '$1')
        .replace(/\s*\(.*$/, '')
        .replace(/(\S):?\s+(?:students? should|registering in) .*$/i, '$1')
        .replace(/^(?:part\s*\d+\s*:|theme\s*\d+\s*:|\d+\s*[:-]|[IVX]+(?:\.|\s*-\s))\s*/i, '')
        .replace(/\w+/g, (word) => TYPOS[word] ?? word)
        .replace(/[\s:.,)"]+$/, '');
    return { full, title, hours: hours ? Number(hours[1] ?? hours[2]) : null, numbered: /^(?:\d+|[IVX]+)\s*[-:]/i.test(full) };
}

// Lists named like "Required Courses" say nothing the heading above them doesn't.
const UNNAMED = /^(?:required|elective) courses?|^(?:a )?students? |^choose /i;

const ONE_OF = /one\s+(?:of the following\s+)?(?:\w+\s+)?(?:tracks?|concentrations?|alternatives?)/i;
const TRACK = /\b(?:concentration|track|pathway)\b(?! requirements)/i;

// Notes under a list, such as "Either CHEM 111 or BIOC 100 should be taken".
const EITHER = /either\s+(?:take\s+)?([A-Z]{2,5} ?\d{3,4}(?:\s*(?:,|or)\s*[A-Z]{2,5} ?\d{3,4})+)/gi;

/** Reads the requirements on a degree's page. */
export function parseDegree(html) {
    const start = html.search(/Required Credit Hours/i);
    if (start < 0) {
        throw new Error('no requirements on the page');
    }
    const page = html.slice(start);
    const credits = Number(page.match(/minimum\s+(\d+)/i)?.[1] ?? 0);
    const courses = {};
    const groups = [];
    const trackNames = [];
    let group;
    let inTracks = false;

    for (const [part, headingHtml] of page.matchAll(/<h4[^>]*>(.*?)<\/h4>|<table.*?<\/table>/gs)) {
        if (headingHtml !== undefined) {
            const { full, title, hours, numbered } = heading(headingHtml);
            const pool = full.match(/^students? shall register\s*\(?\s*(\d+)/i);
            if (pool) {
                inTracks = false;
                // Such as "a maximum of 3 CH from each theme, except theme 11, where all 6 CHs should be taken for a particular language".
                const each = full.match(/maximum of (\d+)/i);
                const language = full.match(/all (\d+) CHs? should be taken for a particular language/i);
                group = { title: 'General Education', hours: Number(pool[1]), each: each && Number(each[1]), language: language && Number(language[1]), blocks: [] };
                groups.push(group);
            } else if (group?.shared && title.startsWith(`${group.title}:`)) {
                group.listTitle = title.slice(group.title.length + 1).trim();
            } else if (title && !full.startsWith('(') && !/^required credit/i.test(full)) {
                group = { title, headingHours: hours, blocks: [] };
                groups.push(group);
                // A concentration can continue under headings that start with its name.
                if (trackNames.some((name) => title.startsWith(name))) {
                    group.track = true;
                } else if (ONE_OF.test(full)) {
                    inTracks = true;
                } else if (TRACK.test(title) || (inTracks && numbered)) {
                    group.track = true;
                    trackNames.push(title.replace(/^concentration\s*\w+\s*:\s*|\s*(?:concentration|track)$/gi, ''));
                } else {
                    inTracks = false;
                }
            }
            continue;
        }
        if (!group) {
            continue;
        }

        const { full, title, hours } = heading(part.match(/<thead.*?<\/thead>/s)?.[0] ?? '');
        const tags = [];
        for (const [, tag, name, value] of part.matchAll(/<td[^>]*>\s*([A-Z]{2,5}\d{3,4}[A-Z]?)\s*<\/td>\s*<td[^>]*>(.*?)<\/td>\s*<td[^>]*>\s*(\d+(?:\.\d+)?)\s*<\/td>/gs)) {
            tags.push(tag);
            courses[tag] = [text(name), Number(value)];
        }
        if (tags.length) {
            const total = tags.reduce((sum, tag) => sum + courses[tag][1], 0);
            const languages = group.each && /^cultural diversity/i.test(title);
            const needed = (languages && group.language) || hours || group.each || total;
            group.blocks.push({
                title: group.listTitle ?? (UNNAMED.test(title) ? '' : title), hours: Math.min(needed, total), courses: tags,
                // Two courses that have to be in the same language.
                ...(languages && needed > group.each ? { oneSubject: true } : {}),
            });
        } else if (ONE_OF.test(full)) {
            inTracks = true;
        } else if (/^free elective|any \d+ courses/i.test(full) || /^free elective/i.test(group.title)) {
            group.blocks.push({ title: 'Free electives', hours: hours ?? 0, courses: [] });
        } else if (/\bminor\b/i.test(full) && hours) {
            group.blocks.push({ title: 'Minor', hours, courses: [] });
        } else if (hours) {
            // The hours are shared by the lists that follow.
            group = { title: group.title, hours, shared: true, track: group.track, blocks: [] };
            groups.push(group);
        }
    }

    const result = groups.filter(({ blocks }) => blocks.length).map(({ title, hours, headingHours, track, blocks }) => {
        const total = blocks.reduce((sum, block) => sum + block.hours, 0);
        const needed = hours ?? headingHours;
        return { title, ...(needed && needed < total ? { hours: needed } : {}), ...(track ? { track } : {}), blocks };
    });
    const either = [...text(page).matchAll(EITHER)].map(([, options]) => options.split(/\s*(?:,|\bor\b)\s*/i).map((tag) => tag.replace(' ', '').toUpperCase()));
    return { credits, groups: result, either, courses };
}

/** The credit hours of everything a degree lists, without its tracks. */
export const listedHours = ({ groups }) => groups.filter(({ track }) => !track)
    .reduce((sum, group) => sum + (group.hours ?? group.blocks.reduce((total, block) => total + block.hours, 0)), 0);

/** Says when the lists of a degree don't add up to its credit hours. */
export function unevenHours(degree) {
    const listed = listedHours(degree);
    return listed > degree.credits || (listed < degree.credits && !degree.groups.some(({ track }) => track))
        ? `Check ${degree.name}: the lists add up to ${listed} credit hours instead of ${degree.credits}` : null;
}

async function fetchPage(url) {
    const response = await fetch(url, { signal: AbortSignal.timeout(30_000) });
    if (!response.ok) {
        throw new Error(`${url}: status ${response.status}`);
    }
    return response.text();
}

export async function syncDegrees(getPage = fetchPage) {
    const index = parseIndex(await getPage(CATALOG + 'index.shtml'));
    const courses = {};
    const degrees = [];
    for (const degree of index) {
        const parsed = parseDegree(await getPage(`${CATALOG}${degree.id}.shtml`));
        if (!parsed.groups.length) {
            throw new Error(`${degree.id}: no requirements found`);
        }
        Object.assign(courses, parsed.courses);
        degrees.push({ ...degree, credits: parsed.credits, groups: parsed.groups, ...(parsed.either.length ? { either: parsed.either } : {}) });
    }
    degrees.sort((a, b) => a.name.localeCompare(b.name));
    return { courses: Object.fromEntries(Object.entries(courses).sort(([a], [b]) => a.localeCompare(b))), degrees };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
    const result = await syncDegrees();
    if (result.degrees.length < 40) {
        throw new Error(`only found ${result.degrees.length} degrees`);
    }
    await writeFile(OUTPUT, JSON.stringify(result) + '\n');
    result.degrees.forEach((degree) => unevenHours(degree) && console.warn(unevenHours(degree)));
    console.log(`Saved ${result.degrees.length} degrees and ${Object.keys(result.courses).length} courses`);
}
