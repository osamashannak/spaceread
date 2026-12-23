import {randomUUID} from 'node:crypto';
import {mkdir, readFile, rename, rm, writeFile} from 'node:fs/promises';
import {dirname, join, resolve} from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {parseEnv} from 'node:util';
import {
    COURSE_LOOKUP_TEXT,
    coursePageText,
    PLANNER_TEXT,
    PROFESSOR_LOOKUP_TEXT,
    professorPageText,
} from '../src/lib/page_metadata_text.ts';

export const UNIVERSITIES = [
    'United Arab Emirates University',
    'Khalifa University',
    'University of Sharjah',
    'American University of Sharjah',
    'Zayed University',
];

const SITE_ORIGIN = 'https://spaceread.net';
const DEFAULT_OUTPUT = fileURLToPath(new URL('../dist/sitemap.xml', import.meta.url));
const DEFAULT_TEMPLATE = fileURLToPath(new URL('../dist/index.html', import.meta.url));
const DEFAULT_PAGES_DIR = fileURLToPath(new URL('../dist/pages', import.meta.url));
const PRODUCTION_ENV = fileURLToPath(new URL('../.env.production', import.meta.url));
// This route displays a restriction notice rather than a public professor profile.
const RESTRICTED_PROFESSORS = new Set(['jawadh@uaeu.ac.ae']);
// App routes other than professor and course pages (see src/router/default.tsx). They get
// a plain copy of index.html so they keep answering 200 once unknown URLs answer 404.
export const APP_ROUTES = ['login', 'notifications', 'schedule', 'privacy', 'terms-of-service'];
// A page file's name is its S3 key. Only plain names are written: anything else keeps
// falling back to index.html exactly as before. Real emails and course tags all match.
const SAFE_SEGMENT = /^[A-Za-z0-9@_-][A-Za-z0-9@._-]*$/;

function validateCatalog(records, key, source) {
    if (!Array.isArray(records)) {
        throw new Error(`${source}: expected a catalog array`);
    }
    for (const [index, record] of records.entries()) {
        if (!record || typeof record !== 'object' || Array.isArray(record)
            || typeof record[key] !== 'string' || !record[key].trim()
            || record[key] !== record[key].trim() || /[\u0000-\u001f\u007f]/u.test(record[key])) {
            throw new Error(`${source}: invalid ${key} in catalog item ${index}`);
        }
    }
    return records;
}

function encodeSegment(value) {
    return encodeURIComponent(value).replace(/[!'()*]/g, character =>
        `%${character.charCodeAt(0).toString(16).toUpperCase()}`);
}

function escapeXml(value) {
    return value.replace(/[&<>"']/g, character => ({
        '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;',
    })[character]);
}

function escapeHtml(value) {
    return value.replace(/[&<>"']/g, character => ({
        '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
    })[character]);
}

export function buildSitemap(professors, courses, {plannerOpen = false} = {}) {
    validateCatalog(professors, 'email', 'Professors');
    validateCatalog(courses, 'tag', 'Courses');
    const urls = new Set([`${SITE_ORIGIN}/professor`, `${SITE_ORIGIN}/course`]);
    if (plannerOpen) {
        urls.add(SITE_ORIGIN + PLANNER_TEXT.canonicalPath);
    }
    for (const {email} of professors) {
        if (!RESTRICTED_PROFESSORS.has(email.toLowerCase())) {
            urls.add(`${SITE_ORIGIN}/professor/${encodeSegment(email)}`);
        }
    }
    for (const {tag} of courses) {
        urls.add(`${SITE_ORIGIN}/course/${encodeSegment(tag)}`);
    }
    if (urls.size > 50_000) {
        throw new Error('Catalog exceeds the 50,000 URL sitemap limit; split it before publishing');
    }
    const xml = '<?xml version="1.0" encoding="UTF-8"?>\n'
        + '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'
        + [...urls].sort().map(url => `  <url><loc>${escapeXml(url)}</loc></url>`).join('\n')
        + '\n</urlset>\n';
    if (Buffer.byteLength(xml, 'utf8') > 50 * 1024 * 1024) {
        throw new Error('Catalog exceeds the 50 MB sitemap limit; split it before publishing');
    }
    return {xml, urlCount: urls.size};
}

function replaceOnce(html, pattern, replacement, what) {
    const matches = html.match(new RegExp(pattern.source, 'g')) ?? [];
    if (matches.length !== 1) {
        throw new Error(`index.html template: expected one ${what}, found ${matches.length}`);
    }
    return html.replace(pattern, () => replacement);
}

// Writes a page's own title, description and canonical into the built index.html.
// data-rh marks the tags as Helmet's, so the app replaces them instead of adding duplicates.
export function applyPageText(template, {title, description, canonicalPath}) {
    if (/<link[^>]+rel=["']canonical["']/i.test(template)) {
        throw new Error('index.html template: already has a canonical link');
    }
    let html = replaceOnce(template, /<title>[^<]*<\/title>/, `<title>${escapeHtml(title)}</title>`, '<title>');
    html = replaceOnce(html, /<meta\s+name=["']description["'][^>]*>/,
        `<meta name="description" content="${escapeHtml(description)}" data-rh="true"/>`, 'meta description');
    return replaceOnce(html, /<\/head>/,
        `    <link rel="canonical" href="${escapeHtml(SITE_ORIGIN + canonicalPath)}" data-rh="true"/>\n</head>`,
        '</head>');
}

function cleanName(value) {
    return typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '';
}

// Returns {pages: [{path, html}], skipped}. Paths are relative to the pages directory:
// professor/<email> and course/<tag> map to S3 keys www/professor/<email> and
// www/course/<tag>; routes/<name> maps to www/<name> (a local file cannot share its
// name with the professor/ and course/ directories).
export function buildPages(template, professors, courses, {plannerOpen = false} = {}) {
    validateCatalog(professors, 'email', 'Professors');
    validateCatalog(courses, 'tag', 'Courses');
    // Fail on a template the page text cannot be written into, before building thousands of pages.
    applyPageText(template, PROFESSOR_LOOKUP_TEXT);

    const pages = new Map();
    let skipped = 0;
    const add = (path, html) => {
        if (!pages.has(path)) {
            pages.set(path, html);
        }
    };

    add('routes/professor', applyPageText(template, PROFESSOR_LOOKUP_TEXT));
    add('routes/course', applyPageText(template, COURSE_LOOKUP_TEXT));
    if (plannerOpen) {
        add('routes/schedule', applyPageText(template, PLANNER_TEXT));
    }
    for (const route of APP_ROUTES) {
        add(`routes/${route}`, template);
    }

    for (const professor of professors) {
        const name = cleanName(professor.name);
        const university = cleanName(professor.university);
        if (!SAFE_SEGMENT.test(professor.email) || !name || !university) {
            skipped++;
            continue;
        }
        add(`professor/${professor.email}`, RESTRICTED_PROFESSORS.has(professor.email.toLowerCase())
            ? template
            : applyPageText(template, professorPageText({...professor, name, university})));
    }
    for (const restricted of RESTRICTED_PROFESSORS) {
        add(`professor/${restricted}`, template);
    }

    for (const course of courses) {
        const name = cleanName(course.name);
        if (!SAFE_SEGMENT.test(course.tag) || !name) {
            skipped++;
            continue;
        }
        add(`course/${course.tag}`, applyPageText(template, coursePageText({tag: course.tag, name})));
    }

    return {
        pages: [...pages].sort(([a], [b]) => a.localeCompare(b)).map(([path, html]) => ({path, html})),
        skipped,
    };
}

async function writePages(pagesDir, pages) {
    // Build the directory beside the old one, then swap it in, so a failure leaves the old pages.
    const destination = resolve(pagesDir);
    const temporary = `${destination}.${randomUUID()}.tmp`;
    try {
        for (const {path, html} of pages) {
            const file = join(temporary, ...path.split('/'));
            await mkdir(dirname(file), {recursive: true});
            await writeFile(file, html, {encoding: 'utf8', flag: 'wx'});
        }
        await rm(destination, {recursive: true, force: true});
        await rename(temporary, destination);
    } finally {
        await rm(temporary, {recursive: true, force: true});
    }
    return destination;
}

async function fetchCatalog(url, key, fetchImpl, timeoutMs) {
    const response = await fetchImpl(url, {
        headers: {Accept: 'application/json'},
        signal: AbortSignal.timeout(timeoutMs),
    });
    if (!response.ok) {
        throw new Error(`${url}: HTTP ${response.status}`);
    }
    if (!/^application\/(?:[\w.+-]+\+)?json(?:\s*;|$)/i.test(response.headers.get('content-type') ?? '')) {
        throw new Error(`${url}: expected a JSON response`);
    }
    let records;
    try {
        records = await response.json();
    } catch (error) {
        throw new Error(`${url}: invalid JSON response`, {cause: error});
    }
    return validateCatalog(records, key, url);
}

export async function generateSitemap({
    outputPath = DEFAULT_OUTPUT,
    // Pages are written only when a template is given (the CLI passes dist/index.html).
    templatePath,
    pagesDir = DEFAULT_PAGES_DIR,
    professorApiOrigin = process.env.SITEMAP_PROFESSOR_API_ORIGIN ?? 'https://professor.api.spaceread.net',
    courseApiOrigin = process.env.SITEMAP_COURSE_API_ORIGIN ?? 'https://course.api.spaceread.net',
    fetchImpl = fetch,
    timeoutMs = 15_000,
    plannerOpen = false,
} = {}) {
    const template = templatePath ? await readFile(templatePath, 'utf8') : undefined;
    const professorRequests = UNIVERSITIES.map(async university => {
        const url = new URL('/professor/all', professorApiOrigin);
        url.searchParams.set('university', university);
        const records = await fetchCatalog(url, 'email', fetchImpl, timeoutMs);
        return records.map(record => ({...record, university}));
    });
    // These list endpoints expose only public catalog data and do not increment views.
    const [professorCatalogs, courses] = await Promise.all([
        Promise.all(professorRequests),
        fetchCatalog(new URL('/course/list', courseApiOrigin), 'tag', fetchImpl, timeoutMs),
    ]);
    const professors = professorCatalogs.flat();
    const {xml, urlCount} = buildSitemap(professors, courses, {plannerOpen});
    // Build every page in memory before touching the existing sitemap or pages.
    const built = template === undefined ? undefined : buildPages(template, professors, courses, {plannerOpen});

    let pages;
    if (built) {
        pages = {
            pagesDir: await writePages(pagesDir, built.pages),
            pageCount: built.pages.length,
            skipped: built.skipped,
        };
    }

    const destination = resolve(outputPath);
    const temporaryPath = `${destination}.${randomUUID()}.tmp`;
    await mkdir(dirname(destination), {recursive: true});
    try {
        await writeFile(temporaryPath, xml, {encoding: 'utf8', flag: 'wx'});
        await rename(temporaryPath, destination);
    } finally {
        await rm(temporaryPath, {force: true});
    }
    return {outputPath: destination, urlCount, ...pages};
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
    readFile(PRODUCTION_ENV, 'utf8').then(env => generateSitemap({
        templatePath: DEFAULT_TEMPLATE,
        // The same setting that opens the planner in the app.
        plannerOpen: parseEnv(env).VITE_SCHEDULE_PLANNER === 'true',
    })).then(({outputPath, urlCount, pagesDir, pageCount, skipped}) => {
        console.log(`Generated ${outputPath} with ${urlCount} public URLs`);
        console.log(`Generated ${pageCount} page files in ${pagesDir} (${skipped} catalog entries left to the app fallback)`);
    }).catch(error => {
        console.error(`Sitemap generation failed: ${error.message}`);
        process.exitCode = 1;
    });
}
