import { readdir, readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as sleep } from 'node:timers/promises';
import { encodePathSegment } from '../src/lib/metadata.ts';

const defaultOutputDir = fileURLToPath(new URL('../dist/', import.meta.url));
const files = [
  ['robots.txt', ['text/plain']],
  ['sitemap.xml', ['application/xml', 'text/xml']],
];
const normalize = (text) => text.replace(/\r\n/g, '\n').replace(/[\t ]+$/gm, '').trimEnd();
const routingHint = 'Check the main domain CloudFront origin path, SPA rewrite/fallback, and cached responses; these URLs must serve the files from this build.';

// One generated page per kind, when the build has them: the professor directory and the
// first professor and course page that carry a canonical link. Serving index.html
// instead (the fallback) has a different title and canonical, so the bodies differ.
async function samplePages(outputDir) {
  const pagesDir = join(outputDir, 'pages');
  const samples = [];
  const add = async (urlPath, file) => samples.push({
    name: urlPath, urlPath, types: ['text/html'], html: true, text: normalize(await readFile(file, 'utf8')),
  });
  let sections;
  try {
    sections = await readdir(pagesDir);
  } catch {
    return samples;
  }
  if (sections.includes('routes')) {
    await add('/professor', join(pagesDir, 'routes', 'professor'));
  }
  for (const section of ['professor', 'course']) {
    if (!sections.includes(section)) continue;
    for (const name of (await readdir(join(pagesDir, section))).sort()) {
      const file = join(pagesDir, section, name);
      if ((await readFile(file, 'utf8')).includes('rel="canonical"')) {
        await add(`/${section}/${encodePathSegment(name)}`, file);
        break;
      }
    }
  }
  return samples;
}

export async function verifyDiscovery({
  origin = 'https://spaceread.net',
  outputDir = defaultOutputDir,
  fetchImpl = fetch,
  attempts = 6,
  retryDelayMs = 10_000,
  timeoutMs = 15_000,
  logger = console,
} = {}) {
  if (!Number.isInteger(attempts) || attempts < 1 || attempts > 12) {
    throw new Error('Discovery verification attempts must be an integer from 1 to 12.');
  }
  const expected = await Promise.all(files.map(async ([name, types]) => {
    const path = join(outputDir, name);
    try {
      return { name, urlPath: `/${name}`, types, html: false, text: normalize(await readFile(path, 'utf8')) };
    } catch (error) {
      throw new Error(`Cannot read expected build file ${path}. Build discovery files before verification.`, { cause: error });
    }
  }));
  expected.push(...await samplePages(outputDir));

  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    const results = await Promise.allSettled(expected.map(async ({ urlPath, types, html, text }) => {
      const url = new URL(urlPath, origin).href;
      try {
        const response = await fetchImpl(url, {
          redirect: 'manual', credentials: 'omit', signal: AbortSignal.timeout(timeoutMs),
        });
        if (response.status !== 200 || response.redirected) {
          throw new Error(`expected HTTP 200 without redirects, received HTTP ${response.status}${response.redirected ? ' after a redirect' : ''}`);
        }
        const body = await response.text();
        if (!html && /<!doctype\s+html|<html[\s>]/i.test(body)) {
          throw new Error('received HTML (likely the SPA fallback) instead of a discovery file');
        }
        const mediaType = (response.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
        if (!types.includes(mediaType)) {
          throw new Error(`expected ${types.join(' or ')}, received ${mediaType || 'no Content-Type'}`);
        }
        if (normalize(body) !== text) {
          throw new Error('contents differ from the current build (stale cache, wrong origin, or incomplete upload)');
        }
      } catch (error) {
        throw new Error(`${url}: ${error.message}`, { cause: error });
      }
    }));
    const failures = results.filter((result) => result.status === 'rejected').map((result) => result.reason.message);
    if (!failures.length) {
      const pages = expected.filter(({ html }) => html).map(({ urlPath }) => urlPath);
      logger.log(`Verified robots.txt and sitemap.xml${pages.length ? ` and pages ${pages.join(', ')}` : ''} at ${new URL(origin).origin} against this build.`);
      return;
    }
    const diagnostic = failures.join('\n');
    if (attempt === attempts) {
      throw new Error(`Discovery verification failed after ${attempts} attempt(s):\n${diagnostic}\n${routingHint}`);
    }
    logger.warn(`Discovery verification attempt ${attempt}/${attempts} failed:\n${diagnostic}\nRetrying in ${retryDelayMs / 1000}s.`);
    await sleep(retryDelayMs);
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const configuredAttempts = process.env.DISCOVERY_VERIFY_ATTEMPTS;
  const attempts = configuredAttempts === undefined ? 6 : /^\d+$/.test(configuredAttempts) ? Number(configuredAttempts) : NaN;
  verifyDiscovery({ origin: process.env.DISCOVERY_SITE_ORIGIN || 'https://spaceread.net', attempts }).catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
