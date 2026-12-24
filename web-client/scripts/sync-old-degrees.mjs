// Copies the course requirements of an earlier undergraduate catalog into
// src/generated/degrees-<year>.json, for students who started under it. Old
// catalogs are only published as PDF files, so turn one into text first:
//   pdftotext -layout undergraduate_programs_2024_2025.pdf 2024.txt
//   node scripts/sync-old-degrees.mjs 2024 2024.txt
// The files are listed on https://www.uaeu.ac.ae/en/dvcaa/aau/prev_catalog.shtml
import { readFile, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { collegeOf, listedHours, parseDegree, unevenHours } from './sync-degrees.mjs';

const TITLE = /^\s*((?:Bachelor|Doctor) of [^.,]+?)\s*$/;
// What every program starts with, under its name.
const INTRODUCTION = /^\s*(?:Description|Admission Requirements|Program Objectives|Program Learning Outcomes)\s*$/;
const COURSE = /^\s{0,6}([A-Z]{2,5})\s*(\d{3,4}[A-Z]?)\b\s*\**\s*(\S.*?)\s+\**\s*(\d{1,2})\s*$/;
// Some are on the line of their title, and some are a range such as "0 - 9".
const HOURS = /^(.*?)\(\s*Required Credit Hours\s*:?\s*(?:\d+\s*-\s*)?(\d+)\s*\)?\s*$/i;
const TOTAL = /(?:Total|Required) Credit Hours\s*:?\s*(?:minimum\s*)?(\d{3})/i;
const AREA = /^(?:area|theme)\s*\d+\s*:?\s*/i;
const AREA_HOURS = 3;
// How far in the names of courses start, so what's there continues one.
const CONTINUED = 8;

const escape = (text) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const slug = (name) => name.toLowerCase().replace(/&/g, 'and').replace(/[^a-z]+/g, '-').replace(/^-|-$/g, '');

/** Writes the requirements like the pages of the current catalog, so both are read the same way. */
export function toPage(lines, credits) {
    const parts = [`<h4>Required Credit Hours : minimum ${credits} hours</h4>`];
    const notes = [];
    let headings = [];
    let table = null;
    let pool = false;
    let last = null;
    let either = false;
    let skipping = false;
    let inTrack = false;
    let streams = false;
    // Such as "Student must choose Language or Literature".
    let options = [];

    const closeTable = () => {
        if (table) {
            const title = table.hours === null || pool ? table.title : `${table.title} (${table.hours} hours)`;
            // Neither belongs to the list above it.
            if (!table.rows.length && /^free elective|\bminor\b/i.test(table.title)) {
                // The second minor can also be free electives, which any course counts for.
                parts.push(`<h4>${/free elective/i.test(table.title) ? 'Free Electives' : table.title.replace(/\s*\(.*/, '')}</h4>`);
            }
            const rows = table.rows.map(({ tag, name, hours }) => `<tr><td>${tag}</td><td>${escape(name)}</td><td>${hours}</td></tr>`);
            parts.push(`<table><thead><tr><th>${escape(title)}</th></tr></thead>${rows.join('')}</table>`);
        }
        table = null;
    };
    const writeHeadings = (list) => list.forEach((heading) => {
        // Every area is needed, so clusters only group them. The other repeats what's above it.
        if (!/^cluster\s*\d|^a student must complete/i.test(heading)) {
            pool = /^students? shall register/i.test(heading);
            // Such as "Elective Physics Courses (Space Sciences Concentration)".
            const named = heading.replace(/^(.*?)\s*\(([^()]*(?:concentration|track))\)$/i, '$2: $1');
            parts.push(`<h4>${escape(named)}</h4>`);
        }
    });

    for (const line of lines) {
        const text = line.trim().replace(/\s+/g, ' ').replace(/\({2,}/g, '(');
        const indent = line.length - line.trimStart().length;
        // A few courses are printed without their hours, unlike those a note names.
        const course = line.match(COURSE) ?? (table && !skipping && `${line}  3`.match(COURSE));
        const hours = line.match(HOURS);
        if (!text || /^(?:Course )?Credits?$|^Hours$|^\d+$/i.test(text)) {
            if (text) {
                closeTable();
                last = null;
            }
        } else if (course) {
            const [, subject, number, name, size] = course;
            if (headings.length || !table) {
                closeTable();
                // An area that doesn't say how much of it is needed.
                const area = AREA.test(headings.at(-1) ?? '') ? headings.pop() : null;
                writeHeadings(headings);
                headings = [];
                table = { title: area?.replace(AREA, '') ?? '', hours: area && AREA_HOURS, rows: [] };
            }
            const next = { tag: subject + number, name: name.trim(), hours: Number(size) };
            if (either && last) {
                notes.push(`Either ${last.tag} or ${next.tag} should be taken.`);
            }
            either = false;
            table.rows.push(next);
            last = next;
        } else if (hours) {
            if (hours[1].trim()) {
                headings.push(hours[1].trim());
            }
            skipping = false;
            closeTable();
            let title = headings.pop() ?? '';
            // One of several concentrations, which are otherwise headings of their own.
            const track = /^\d+\s*:/.test(title) ? title
                : options.filter((option) => title.startsWith(option)).map((option) => `${option} Concentration`)[0];
            if (track || (inTrack && !headings.length)) {
                headings.push(track ?? title);
                title = 'Required Courses';
            }
            inTrack = Boolean(track);
            writeHeadings(headings);
            headings = [];
            // Courses can come from any of the streams, so they share their hours.
            if (/\bstream\b/i.test(title) && !streams) {
                parts.push(`<table><thead><tr><th>Streams (${hours[2]} hours)</th></tr></thead></table>`);
                streams = true;
            }
            table = { title: title.replace(AREA, ''), hours: Number(hours[2]), rows: [] };
            last = null;
        } else if (indent < CONTINUED && (/^\(?registering in any/i.test(text) || skipping)) {
            // The language courses already say what comes after what.
            skipping = !/respectively/i.test(text);
        } else if (/^or$/i.test(text)) {
            either = true;
        } else if (text.startsWith('*')) {
            notes.push(text);
            last = null;
        } else if (indent >= CONTINUED) {
            if (last && !either) {
                last.name += ` ${text}`;
            } else if (notes.length) {
                notes.push(`${notes.pop()} ${text}`);
            }
        } else if (headings.length && (text.startsWith('(') || unclosed(headings[headings.length - 1]))) {
            headings.push(`${headings.pop()} ${text}`);
        } else {
            headings.push(text);
            last = null;
            options = text.match(/must choose (\w+) or (\w+)$/i)?.slice(1) ?? options;
        }
    }
    closeTable();
    writeHeadings(headings);
    return `${parts.join('')}<p>${escape(notes.join(' '))}</p>`;
}

const unclosed = (text) => text.split('(').length > text.split(')').length;

/** Puts the free electives of a degree together, since they count the same. */
function mergeFreeElectives(groups) {
    const isFree = ({ title }) => title === 'Free electives';
    const [first, ...others] = groups.flatMap(({ blocks }) => blocks.filter(isFree));
    if (!others.length) {
        return groups;
    }
    const hours = others.reduce((sum, block) => sum + block.hours, first.hours);
    return groups
        .map((group) => ({ ...group, blocks: group.blocks.filter((block) => block === first || !isFree(block)).map((block) => block === first ? { ...first, hours } : block) }))
        .filter(({ blocks }) => blocks.length);
}

const MINOR = /^Minor (?:(?:in|of) )+/;
const MINOR_HOURS = 18;
const MINOR_END = /^(?:(?:Bachelor|Doctor|Minor) (?:of|in) [^.,]+|(?:College|Department) of [^.]+|Description|Program (?:Objectives|Learning Outcomes)|.*Course Descriptions?.*)$/;

/** Reads the minors that the table of contents names, except the few that depend on the student's major. */
export function parseMinors(lines) {
    const plain = lines.map((line) => line.trim().replace(/\s+/g, ' '));
    const names = new Set(plain.filter((line) => MINOR.test(line) && line.includes('....')).map((line) => line.replace(/\s*\.{3}.*/, '')));
    const minors = [];
    const courses = {};
    for (const name of names) {
        const heading = plain.indexOf(name);
        const start = heading < 0 ? -1 : plain.findIndex((line, i) => i > heading && /^(?:Degree|Minor|Program) Requirements|Required Credit Hours/i.test(line));
        if (start < 0) {
            continue;
        }
        const end = plain.findIndex((line, i) => i > start && MINOR_END.test(line));
        const parsed = parseDegree(toPage(lines.slice(start, end < 0 ? undefined : end), MINOR_HOURS));
        const depends = parsed.groups.some(({ title }) => /\bmajors?\b/i.test(title));
        if (listedHours(parsed) === MINOR_HOURS && !depends) {
            Object.assign(courses, parsed.courses);
            minors.push({ id: slug(name), name: name.replace(MINOR, ''), credits: MINOR_HOURS, groups: parsed.groups });
        }
    }
    return { courses, minors: minors.sort((a, b) => a.name.localeCompare(b.name)) };
}

/** Reads every bachelor and doctor degree of a catalog. */
export function parseCatalog(text) {
    const lines = text.replaceAll('\f', '').replaceAll('GEEMEEM', 'GEEM').split('\n');
    const filled = (from, count) => lines.slice(from, from + 12).filter((line) => line.trim()).slice(0, count).join('\n');
    const courses = {};
    const degrees = new Map();
    let college;
    for (let i = 0; i < lines.length; i++) {
        if (/^\s*College of [^.()]+$/.test(lines[i])) {
            college = collegeOf(lines[i]) ?? college;
        }
        const name = lines[i].match(TITLE)?.[1];
        if (!name || !/^\s*Description/m.test(filled(i + 1, 3))) {
            continue;
        }
        const start = lines.findIndex((line, j) => j > i && /^\s*(?:Degree Requirements|Required Credit Hours\s*:?\s*minimum)/i.test(line));
        const end = lines.findIndex((line, j) => j > start && INTRODUCTION.test(line));
        const body = lines.slice(start, end < 0 ? undefined : end);
        const credits = Number(body.slice(0, 6).join(' ').match(TOTAL)?.[1] ?? 0);
        const parsed = parseDegree(toPage(body.slice(1).filter((line) => !TOTAL.test(line)), credits));
        Object.assign(courses, parsed.courses);
        const degree = { id: slug(name), name, college, credits, groups: mergeFreeElectives(parsed.groups), ...(parsed.either.length ? { either: parsed.either } : {}) };
        // One catalog forgot the total of a degree.
        degrees.set(degree.id, credits ? degree : { ...degree, credits: listedHours(degree) });
    }
    const needed = [...degrees.values()].some(({ groups }) => groups.some(({ blocks }) => blocks.some(({ title }) => title === 'Minor')));
    const { minors, courses: others } = needed ? parseMinors(lines) : { minors: [] };
    // The names in the degrees come first, because minors shorten some.
    Object.entries(others ?? {}).forEach(([tag, course]) => courses[tag] ??= course);
    return {
        ...(minors.length ? { minors } : {}),
        courses: Object.fromEntries(Object.entries(courses).sort(([a], [b]) => a.localeCompare(b))),
        degrees: [...degrees.values()].sort((a, b) => a.name.localeCompare(b.name)),
    };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
    const [year, file] = process.argv.slice(2);
    const result = parseCatalog(await readFile(file, 'utf8'));
    if (result.degrees.length < 40) {
        throw new Error(`only found ${result.degrees.length} degrees`);
    }
    await writeFile(new URL(`../src/generated/degrees-${year}.json`, import.meta.url), JSON.stringify(result) + '\n');
    result.degrees.forEach((degree) => unevenHours(degree) && console.warn(unevenHours(degree)));
    console.log(`Saved ${result.degrees.length} degrees and ${Object.keys(result.courses).length} courses`);
}
