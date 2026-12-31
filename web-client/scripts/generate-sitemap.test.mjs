import assert from 'node:assert/strict';
import {mkdir, mkdtemp, readFile, readdir, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {test} from 'node:test';
import {
    applyPageText,
    APP_ROUTES,
    buildPages,
    buildSitemap,
    generateSitemap,
    UNIVERSITIES,
} from './generate-sitemap.mjs';

const professors = [
    {email: 'z@example.edu', name: 'Z'},
    {email: 'o\'neil+math&science@example.edu', name: 'O\'Neil'},
    {email: 'z@example.edu', name: 'Z duplicate'},
    {email: 'jawadh@uaeu.ac.ae', name: 'Memorial'},
];
const courses = [{tag: 'CS/101 & "Intro"'}, {tag: 'CS/101 & "Intro"'}, {tag: 'ARAB \u0623'}];

test('builds deterministic, unique public URLs with encoded path segments', () => {
    const result = buildSitemap(professors, courses);
    assert.equal(result.xml, buildSitemap([...professors].reverse(), [...courses].reverse()).xml);
    assert.equal(result.urlCount, 6);
    assert.equal(result.xml, `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <url><loc>https://spaceread.net/course</loc></url>
  <url><loc>https://spaceread.net/course/ARAB%20%D8%A3</loc></url>
  <url><loc>https://spaceread.net/course/CS%2F101%20%26%20%22Intro%22</loc></url>
  <url><loc>https://spaceread.net/professor</loc></url>
  <url><loc>https://spaceread.net/professor/o%27neil%2Bmath%26science%40example.edu</loc></url>
  <url><loc>https://spaceread.net/professor/z%40example.edu</loc></url>
</urlset>
`);
    assert.doesNotMatch(result.xml, /jawadh|lastmod|login|notifications|university/);
});

async function outputFixture(t) {
    const directory = await mkdtemp(join(tmpdir(), 'spaceread-sitemap-'));
    t.after(() => rm(directory, {recursive: true, force: true}));
    const outputPath = join(directory, 'sitemap.xml');
    await writeFile(outputPath, 'previous sitemap');
    return {directory, outputPath};
}

test('reads all five university lists including Zayed profiles and courses, then atomically replaces output', async t => {
    const {directory, outputPath} = await outputFixture(t);
    const requests = [];
    const zayedProfessor = {email: 'zu.faculty@zu.ac.ae', name: 'ZU Faculty'};
    const result = await generateSitemap({
        outputPath,
        professorApiOrigin: 'http://professors.test:4000',
        courseApiOrigin: 'http://courses.test:5000',
        fetchImpl: async (url, options) => {
            requests.push(new URL(url));
            assert.ok(options.signal instanceof AbortSignal);
            assert.equal(options.headers.Accept, 'application/json');
            assert.equal(options.credentials, undefined);
            if (url.pathname === '/professor/all') {
                assert.equal(url.origin, 'http://professors.test:4000');
                return Response.json(url.searchParams.get('university') === 'Zayed University'
                    ? [zayedProfessor] : professors);
            }
            assert.equal(url.href, 'http://courses.test:5000/course/list');
            return Response.json(courses);
        },
    });
    assert.equal(requests.length, 6);
    assert.deepEqual(requests.filter(url => url.pathname === '/professor/all')
        .map(url => url.searchParams.get('university')).sort(), [...UNIVERSITIES].sort());
    assert.equal(result.urlCount, 7);
    const generated = await readFile(outputPath, 'utf8');
    assert.equal(generated, buildSitemap([...professors, zayedProfessor], courses).xml);
    assert.match(generated, /https:\/\/spaceread\.net\/professor\/zu\.faculty%40zu\.ac\.ae/);
    assert.deepEqual(await readdir(directory), ['sitemap.xml']);
});

const failures = [
    ['HTTP failure', () => new Response('unavailable', {status: 503}), /HTTP 503/],
    ['HTML fallback', () => new Response('<html>Loading</html>', {
        headers: {'content-type': 'text/html'},
    }), /expected a JSON response/],
    ['broken JSON', () => new Response('{', {
        headers: {'content-type': 'application/json'},
    }), /invalid JSON response/],
    ['non-array JSON', () => Response.json({error: 'failed'}), /expected a catalog array/],
    ['missing identifier', () => Response.json([{name: 'Missing tag'}]), /invalid tag/],
    ['blank identifier', () => Response.json([{tag: ' '}]), /invalid tag/],
    ['invalid record', () => Response.json([null]), /invalid tag/],
];

for (const [name, response, expectedError] of failures) {
    test(`${name} leaves the existing sitemap untouched`, async t => {
        const {directory, outputPath} = await outputFixture(t);
        await assert.rejects(generateSitemap({
            outputPath,
            fetchImpl: async url => url.pathname === '/course/list'
                ? response() : Response.json(professors),
        }), expectedError);
        assert.equal(await readFile(outputPath, 'utf8'), 'previous sitemap');
        assert.deepEqual(await readdir(directory), ['sitemap.xml']);
    });
}

test('invalid professor catalog also prevents a partial sitemap', async t => {
    const {outputPath} = await outputFixture(t);
    await assert.rejects(generateSitemap({
        outputPath,
        fetchImpl: async url => url.pathname === '/professor/all'
            ? Response.json([{email: 123}]) : Response.json(courses),
    }), /invalid email/);
    assert.equal(await readFile(outputPath, 'utf8'), 'previous sitemap');
});

test('slow catalog requests are aborted without replacing the sitemap', async t => {
    const {outputPath} = await outputFixture(t);
    // Keep the event loop active because AbortSignal.timeout uses an unref'ed timer.
    const keepAlive = setInterval(() => {}, 1000);
    t.after(() => clearInterval(keepAlive));
    await assert.rejects(generateSitemap({
        outputPath,
        timeoutMs: 10,
        fetchImpl: async (_url, {signal}) => new Promise((resolve, reject) => {
            signal.addEventListener('abort', () => reject(signal.reason), {once: true});
        }),
    }), {name: 'TimeoutError'});
    assert.equal(await readFile(outputPath, 'utf8'), 'previous sitemap');
});

const template = `<!doctype html>
<html lang="en">
<head>
    <meta charset="UTF-8"/>
    <title>SpaceRead · Generic</title>
    <meta name="description" content="Generic description." data-rh="true"/>
    <script type="module" crossorigin src="https://static.example/v1/index.js"></script>
</head>
<body><div id="root"></div></body>
</html>
`;

function head(html) {
    return {
        title: html.match(/<title>([^<]*)<\/title>/)?.[1],
        description: html.match(/<meta name="description" content="([^"]*)" data-rh="true"\/>/)?.[1],
        canonicals: [...html.matchAll(/<link rel="canonical" href="([^"]*)" data-rh="true"\/>/g)].map(m => m[1]),
    };
}

test('applyPageText writes escaped page tags Helmet can take over, and keeps the rest of the page', () => {
    const html = applyPageText(template, {
        title: 'A & B <x> "q"',
        description: 'It\'s <fine> & "safe"',
        canonicalPath: '/professor/a%40b.c',
    });
    assert.deepEqual(head(html), {
        title: 'A &amp; B &lt;x&gt; &quot;q&quot;',
        description: 'It&#39;s &lt;fine&gt; &amp; &quot;safe&quot;',
        canonicals: ['https://spaceread.net/professor/a%40b.c'],
    });
    assert.match(html, /<script type="module" crossorigin src="https:\/\/static\.example\/v1\/index\.js"><\/script>/);
    assert.equal(html.match(/<meta name="description"/g).length, 1);
});

test('applyPageText refuses templates it cannot write into safely', () => {
    const text = {title: 't', description: 'd', canonicalPath: '/'};
    assert.throws(() => applyPageText(template.replace(/<title>[^<]*<\/title>/, ''), text), /one <title>, found 0/);
    assert.throws(() => applyPageText(template.replace('</head>', '<title>x</title></head>'), text), /one <title>, found 2/);
    assert.throws(() => applyPageText(template.replace(/<meta name="description"[^>]*>/, ''), text), /one meta description/);
    assert.throws(() => applyPageText(template.replace('</head>', '<link rel="canonical" href="/"></head>'), text),
        /already has a canonical/);
});

const pageProfessors = [
    {email: 'b.prof@uaeu.ac.ae', name: '  Bea   Prof ', university: 'United Arab Emirates University'},
    {email: 'a-prof@ku.ac.ae', name: 'Ann Prof', university: 'Khalifa University'},
    {email: 'b.prof@uaeu.ac.ae', name: 'Duplicate', university: 'Zayed University'},
    {email: 'o\'neil+x@example.edu', name: 'Unsafe Key', university: 'Khalifa University'},
    {email: 'blank@uaeu.ac.ae', name: '  ', university: 'United Arab Emirates University'},
    {email: 'jawadh@uaeu.ac.ae', name: 'Memorial', university: 'United Arab Emirates University'},
];
const pageCourses = [
    {tag: 'MATH105', name: 'Calculus I'},
    {tag: 'GESU121', name: 'Sustainability '},
    {tag: 'EMPTY100', name: ''},
    {tag: 'CS/101', name: 'Slash'},
    {tag: '..', name: 'Dots'},
];

test('buildPages writes one page per safe professor and course, plus every app route', () => {
    const {pages, skipped} = buildPages(template, pageProfessors, pageCourses);
    const byPath = new Map(pages.map(page => [page.path, page.html]));
    assert.deepEqual([...byPath.keys()], [
        'course/GESU121',
        'course/MATH105',
        'professor/a-prof@ku.ac.ae',
        'professor/b.prof@uaeu.ac.ae',
        'professor/jawadh@uaeu.ac.ae',
        'routes/account',
        'routes/course',
        'routes/guidelines',
        'routes/login',
        'routes/notifications',
        'routes/privacy',
        'routes/professor',
        'routes/reset-password',
        'routes/schedule',
        'routes/signup',
        'routes/terms-of-service',
    ]);
    assert.equal(skipped, 5);
    assert.deepEqual(head(byPath.get('professor/b.prof@uaeu.ac.ae')), {
        title: 'Bea Prof Reviews &amp; Ratings · United Arab Emirates University · SpaceRead',
        description: 'Read student reviews and ratings for Bea Prof at United Arab Emirates University on SpaceRead.',
        canonicals: ['https://spaceread.net/professor/b.prof%40uaeu.ac.ae'],
    });
    assert.deepEqual(head(byPath.get('course/GESU121')), {
        title: 'GESU121: Sustainability · UAEU Course Materials · SpaceRead',
        description: 'Read and share notes, slides, videos, and files for GESU121: Sustainability at United Arab Emirates University (UAEU).',
        canonicals: ['https://spaceread.net/course/GESU121'],
    });
    assert.deepEqual(head(byPath.get('routes/professor')).canonicals, ['https://spaceread.net/professor']);
    assert.deepEqual(head(byPath.get('routes/course')).canonicals, ['https://spaceread.net/course']);
    // The memorial page and other app routes keep the generic page and its noindex handling in the app.
    assert.equal(byPath.get('professor/jawadh@uaeu.ac.ae'), template);
    for (const route of APP_ROUTES) {
        assert.equal(byPath.get(`routes/${route}`), template);
    }
});

test('the planner is only listed once it is open', () => {
    assert.ok(!buildSitemap([], []).xml.includes('/schedule'));
    assert.ok(buildSitemap([], [], {plannerOpen: true}).xml.includes('<loc>https://spaceread.net/schedule</loc>'));
    const page = buildPages(template, [], [], {plannerOpen: true}).pages.find(({path}) => path === 'routes/schedule');
    assert.deepEqual(head(page.html).canonicals, ['https://spaceread.net/schedule']);
});

test('generateSitemap writes pages beside the sitemap and replaces old pages', async t => {
    const {directory, outputPath} = await outputFixture(t);
    const templatePath = join(directory, 'index.html');
    const pagesDir = join(directory, 'pages');
    await writeFile(templatePath, template);
    await mkdir(join(pagesDir, 'professor'), {recursive: true});
    await writeFile(join(pagesDir, 'professor', 'removed@uaeu.ac.ae'), 'stale');

    const result = await generateSitemap({
        outputPath, templatePath, pagesDir,
        fetchImpl: async url => url.pathname === '/professor/all'
            ? Response.json(url.searchParams.get('university') === 'Khalifa University'
                ? [{email: 'a-prof@ku.ac.ae', name: 'Ann Prof'}] : [])
            : Response.json([{tag: 'MATH105', name: 'Calculus I'}]),
    });

    assert.equal(result.pageCount, 14);
    assert.equal(result.skipped, 0);
    assert.deepEqual((await readdir(join(pagesDir, 'professor'))).sort(), ['a-prof@ku.ac.ae', 'jawadh@uaeu.ac.ae']);
    assert.equal(head(await readFile(join(pagesDir, 'professor', 'a-prof@ku.ac.ae'), 'utf8')).title,
        'Ann Prof Reviews &amp; Ratings · Khalifa University · SpaceRead');
    assert.deepEqual(await readdir(join(pagesDir, 'course')), ['MATH105']);
    assert.deepEqual((await readdir(directory)).sort(), ['index.html', 'pages', 'sitemap.xml']);
});

test('a catalog failure leaves the existing pages untouched', async t => {
    const {directory, outputPath} = await outputFixture(t);
    const templatePath = join(directory, 'index.html');
    const pagesDir = join(directory, 'pages');
    await writeFile(templatePath, template);
    await mkdir(join(pagesDir, 'course'), {recursive: true});
    await writeFile(join(pagesDir, 'course', 'MATH105'), 'previous page');

    await assert.rejects(generateSitemap({
        outputPath, templatePath, pagesDir,
        fetchImpl: async url => url.pathname === '/course/list'
            ? new Response('unavailable', {status: 503}) : Response.json([]),
    }), /HTTP 503/);
    assert.equal(await readFile(join(pagesDir, 'course', 'MATH105'), 'utf8'), 'previous page');
    assert.deepEqual((await readdir(directory)).sort(), ['index.html', 'pages', 'sitemap.xml']);
});
