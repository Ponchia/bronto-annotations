/**
 * Verify the generated GitHub Pages artifact without trusting a browser-only
 * smoke test. The checker is deliberately independent of GitHub availability.
 */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { audienceConfig } from '../site/audience-config.mjs';
import { readFile, stat, readdir } from 'node:fs/promises';
import { resolve, dirname, relative, join, extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { JSDOM } from 'jsdom';
import { offersInstall } from './site-release.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const target = join(root, '_site');
const hostname = 'https://docs.zeno.observer/bronto-annotations/';
const exampleCatalog = JSON.parse(await readFile(join(root, 'examples/catalog.json'), 'utf8'));
const examples = [
  'index',
  'svg-basic',
  'react-basic',
  'react-incremental',
  'react-worker',
  'bronto-report',
  'dom-basic',
  'vega-basic',
  'mermaid-basic',
  'd2-basic',
  'react-flow-basic',
  'style-gallery',
];
const required = [
  'index.html',
  'first-annotation/index.html',
  'docs/index.html',
  'docs/context-quickstart.html',
  'docs/adoption-evidence.html',
  'docs/getting-started.html',
  'docs/troubleshooting.html',
  'docs/core-guide.html',
  'docs/react-guide.html',
  'docs/adapter-guide.html',
  'docs/integration-recipes.html',
  'docs/api-reference.html',
  'examples/index.html',
  'favicon.svg',
  'site.css',
  'privacy/index.html',
  'audience-client.js',
  'audience-config.mjs',
  'audience-init.js',
  'audience.css',
  'media/social.jpg',
  ...examples.map((x) => 'examples/' + x + '/index.html'),
];
const imageNames = [
  'svg-basic',
  'react-flow-basic',
  'vega-basic',
  'mermaid-basic',
];
for (const name of imageNames) required.push('media/' + name + '.jpg');
const files = [];

async function collect(folder) {
  const names = await readdir(folder, { withFileTypes: true });
  for (const item of names) {
    const p = join(folder, item.name);
    if (item.isDirectory()) await collect(p);
    if (item.isFile()) files.push(p);
  }
}
await collect(target);
const existing = new Set(
  files.map((x) => relative(target, x).split('\\').join('/')),
);
for (const name of required)
  assert(existing.has(name), 'Missing published file: ' + name);
assert(
  [...existing].filter((x) => x.startsWith('docs/') && x.endsWith('.html'))
    .length >= 25,
  'Complete static HTML documentation index required',
);
assert(
  examples.every((x) => existing.has('examples/' + x + '/index.html')),
  'All twelve actual Vite example fixtures must be published',
);

const verificationFile = 'googlecd800168743a1e13.html';
assert.equal(
  await readFile(join(target, verificationFile), 'utf8'),
  'google-site-verification: googlecd800168743a1e13.html',
  'Search ownership verification must not acquire page markup or version notices',
);
const pages = [...existing].filter(
  (x) => extname(x) === '.html' && x !== verificationFile,
);
let links = 0;
const anchors = new Map();
const fragmentLinks = [];
for (const rel of pages) {
  const doc = new JSDOM(await readFile(join(target, rel), 'utf8'));
  const html = doc.window.document;
  if (rel === 'docs/index.html') {
    const current = html.querySelector('[data-doc-group][aria-label="Current package guides"]');
    const historical = html.querySelector('[data-doc-group][aria-label="Reference and historical evidence"]');
    assert(current?.querySelector('a[href="./adoption-evidence.html"]'),
      'Current first-use adoption guide must be discoverable among active guides');
    assert(!historical?.querySelector('a[href="./adoption-evidence.html"]'),
      'Current adoption guide must not be mislabeled as historical evidence');
  }
  anchors.set(rel, new Set([...html.querySelectorAll('[id]')].map((node) => node.id)));
  assert(
    html.querySelector('html[lang="en"]'),
    'Missing document language: ' + rel,
  );
  assert(html.querySelector('title')?.textContent, 'Missing title: ' + rel);
  const canonicalPath = rel === 'index.html' ? '' : rel.replace(/\/index\.html$/, '/');
  const canonicals = html.head.querySelectorAll('link[rel~="canonical" i]');
  assert.equal(canonicals.length, 1, 'Exactly one canonical URL required: ' + rel);
  assert.equal(canonicals[0].getAttribute('href'), hostname + canonicalPath,
    'Canonical must identify the exact public page: ' + rel);
  const descriptions = html.head.querySelectorAll('meta[name="description" i]');
  assert.equal(descriptions.length, 1, 'Exactly one description required: ' + rel);
  assert(descriptions[0].getAttribute('content')?.trim(), 'Empty description: ' + rel);
  const demoName = /^examples\/([^/]+)\/index\.html$/.exec(rel)?.[1];
  if (demoName) {
    assert.equal(html.title, exampleCatalog[demoName].title + ' — Bronto Annotations',
      'Demo title must describe its catalog example: ' + rel);
    assert.equal(descriptions[0].getAttribute('content'), exampleCatalog[demoName].summary,
      'Demo description must match its catalog summary: ' + rel);
  }
  const published = JSON.parse(await readFile(join(target, 'release-status.json'), 'utf8'));
  const notices = html.querySelectorAll('[data-release-notice]');
  assert.equal(notices.length, 1, 'Every direct entry needs a version notice: ' + rel);
  assert.equal(notices[0].getAttribute('data-source-version'), published.sourceVersion);
  assert.equal(notices[0].getAttribute('data-stable-version'), published.stableVersion);
  assert(notices[0].textContent.includes(published.stableVersion));
  const identity = notices[0].querySelector('[data-release-identity]');
  const disclosure = notices[0].querySelector('details');
  assert(identity && disclosure, 'Version identity and install disclosure required: ' + rel);
  assert(!disclosure.contains(identity), 'Source/stable identity must stay visible when collapsed: ' + rel);
  assert(!disclosure.hasAttribute('open'), 'Version guidance must start collapsed: ' + rel);
  assert.equal(disclosure.firstElementChild?.tagName, 'SUMMARY');
  assert.equal(identity.querySelector('a')?.getAttribute('href'), published.stableDocs);
  assert(disclosure.textContent.includes(published.stableInstall), 'Exact stable install missing: ' + rel);
  if (published.previewVersion) {
    assert(offersInstall(disclosure.textContent, published.previewVersion));
    assert.equal(disclosure.querySelector('[data-candidate-docs]')?.getAttribute('href'),
      `https://github.com/Ponchia/bronto-annotations/blob/v${published.previewVersion}/docs/README.md`);
  }
  if (!published.sourcePublished) {
    assert(disclosure.textContent.includes('Publication of this source is not confirmed'));
    assert(!offersInstall(disclosure.textContent, published.sourceVersion));
  }
  // The existing Cloudflare beacon stays on the editorial pages. The restricted
  // initializer is added only to public artifacts, never to the npm runtime.
  const editorial = rel === 'index.html' || rel.startsWith('docs/') || rel === 'examples/index.html';
  const beacons = [...html.querySelectorAll('script')].filter((node) =>
    node.textContent.includes('static.cloudflareinsights.com/beacon.min.js'),
  );
  const cloudflareExpected = editorial && !audienceConfig.enabled;
  assert.equal(beacons.length, Number(cloudflareExpected), 'Unexpected analytics script in ' + rel);
  if (cloudflareExpected) {
    assert.match(beacons[0].textContent, /window\.location\.hostname === 'docs\.zeno\.observer'/);
    assert.match(beacons[0].textContent, /window\.location\.pathname\.startsWith\('\/bronto-annotations\/\'\)/);
    assert.match(beacons[0].textContent, /beacon\.setAttribute\('data-cf-beacon'/);
  }

  const audienceLoaders = [...html.querySelectorAll('script[type="module"][src]')]
    .filter((node) => node.getAttribute('src').endsWith('audience-init.js'));
  const portable = rel === 'first-annotation/index.html';
  assert.equal(audienceLoaders.length, portable ? 0 : 1, 'Unexpected audience initializer count: ' + rel);
  assert.equal(html.querySelectorAll('[data-audience-preference]').length, portable ? 0 : 1,
    'Unexpected preference control count: ' + rel);
  assert(html.querySelector('footer a[href$="privacy/"]'), 'Missing footer privacy link: ' + rel);

  // Actual example fixtures have their own layout contract, and source links
  // are on the editorial pages rather than the test fixture itself.
  // Authored Markdown may contain HTML snippets. The static docs renderer
  // must never ship active HTML (inline script/event handlers). Search UI JS
  // is independently authored and allowed only on the docs index.
  if (rel.startsWith('docs/') && rel !== 'docs/index.html') {
    assert.equal(html.querySelectorAll('.docs-sidebar a[href$="/e2e-plan.html"]').length, 0,
      'Historical scope must not enter current guide navigation: ' + rel);
    assert.equal(
      html.querySelectorAll('script').length, 1 + Number(cloudflareExpected),
      'Generated Markdown must not add scripts beyond the approved analytics loaders: ' + rel,
    );
    assert.equal(
      html.querySelectorAll('iframe,object,embed,form').length,
      0,
      'Unsafe active HTML in generated documentation: ' + rel,
    );
    for (const el of html.querySelectorAll('*')) {
      for (const attr of [...el.attributes]) {
        assert(!/^on/i.test(attr.name), 'Inline handler in ' + rel);
      }
    }
  }
  if (rel === 'index.html' || rel.startsWith('docs/')) {
    assert(
      html.querySelector('main'),
      'Editorial page has no main landmark: ' + rel,
    );
  }
  for (const node of html.querySelectorAll('[href],[src]')) {
    const raw = node.getAttribute('href') ?? node.getAttribute('src');
    if (
      !raw ||
      raw.startsWith('data:') ||
      raw.startsWith('mailto:')
    )
      continue;
    const url = new URL(raw, new URL(rel, hostname));
    if (
      url.origin !== new URL(hostname).origin ||
      !url.pathname.startsWith('/bronto-annotations/')
    )
      continue;
    const location = decodeURIComponent(url.pathname).replace(
      /^\/bronto-annotations\/?/,
      '',
    );
    let resolved =
      location === ''
        ? 'index.html'
        : location.endsWith('/')
          ? location + 'index.html'
          : location;
    if (!existing.has(resolved) && existing.has(resolved + '/index.html'))
      resolved += '/index.html';
    assert(
      existing.has(resolved),
      'Broken published link from ' + rel + ': ' + raw + ' -> ' + resolved,
    );
    if (url.hash && extname(resolved) === '.html') {
      fragmentLinks.push({ source: rel, target: resolved, id: decodeURIComponent(url.hash.slice(1)), raw });
    }
    links++;
  }
  doc.window.close();
}
for (const link of fragmentLinks) {
  assert(anchors.get(link.target)?.has(link.id),
    `Broken published section link from ${link.source}: ${link.raw}`);
}
const docsIndex = new JSDOM(await readFile(join(target, 'docs/index.html'), 'utf8'));
const docsHtml = docsIndex.window.document;
assert.equal(docsHtml.querySelectorAll(
  '[aria-label="Current package guides"] a[href="./e2e-plan.html"]').length, 0,
  'Historical scope must not be promoted into current package guides');
assert.equal(docsHtml.querySelectorAll(
  '[aria-label="Reference and historical evidence"] a[href="./e2e-plan.html"]').length, 1,
  'Historical scope must remain discoverable in its own reference group');
docsIndex.window.close();
const historicalPlan = new JSDOM(await readFile(join(target, 'docs/e2e-plan.html'), 'utf8'));
assert(historicalPlan.window.document.querySelector('.docs-prose > blockquote')?.textContent
  .includes('Historical verification record'), 'Direct entry needs its historical scope notice');
historicalPlan.window.close();
const firstGuide = new JSDOM(await readFile(join(target, 'docs/getting-started.html'), 'utf8'));
const sectionLinks = firstGuide.window.document.querySelectorAll('details.docs-contents nav a[href^="#"]');
assert(sectionLinks.length >= 5, 'First-use guide must offer derived in-page section links');
firstGuide.window.close();
const homepage = await readFile(join(target, 'index.html'), 'utf8');
const home = new JSDOM(homepage);
assert(
  home.window.document.querySelector(
    '#annotation-controls input[type="range"]',
  ),
  'Product site needs live functional layout controls',
);
assert(
  home.window.document.querySelectorAll('.example-card a[href*="examples/"]')
    .length >= 4,
  'Real example links should be part of the editorial surface',
);
const strategyControl = home.window.document.querySelector('#placement-mode');
assert(strategyControl?.tagName === 'SELECT'
  && strategyControl.options.length === 2
  && strategyControl.options[0].value === 'automatic'
  && strategyControl.options[1].value === 'fixed',
  'Published playground must expose a labeled automatic/fixed baseline comparison');
assert(home.window.document.querySelector('#layout-inspector-details #scene-note-list'),
  'Playground must offer a readable full-text alternative to scaled SVG notes');
assert(home.window.document.querySelector('#layout-findings'),
  'Playground should expose actual per-annotation placement findings');
assert(home.window.document.querySelector('#obstacle-overlap-count'),
  'Published placement comparison must report real obstacle overlap');
assert.equal(home.window.document.querySelectorAll('[data-scene]').length, 3,
  'Playground needs three real, keyboard-operable scenario presets');
assert(home.window.document.querySelector('#comparison-result[role="status"]'),
  'Playground must communicate a real cross-strategy comparison');
assert(home.window.document.querySelector('details.scene-source #scene-source-code'),
  'Current layout parameters must be reproducible from the playground');
assert(home.window.document.querySelector('.chart-viewport[tabindex="0"][role="region"] .chart-stage'),
  'Narrow screens need a keyboard-navigable chart viewport');
assert(home.window.document.querySelector('.chart-scroll-hint'),
  'The chart must explain horizontal navigation on small screens');
assert(home.window.document.querySelector('#copy-scene-link[type="button"]'),
  'The playground must expose an explicit share action');
assert(home.window.document.querySelector('#scene-link[readonly][aria-describedby="scene-link-help"]'),
  'Scene links need a copyable labeled fallback');
assert(home.window.document.querySelector('#toggle-placement[aria-controls="annotation-overlay"]'),
  'A comparison action must be available beside the chart');
assert(home.window.document.querySelector('.quick-links a[href="./docs/context-quickstart.html"]'),
  'Host chooser must lead directly to its actual guide');
const starter = home.window.document.querySelector('#starter-code')?.textContent ?? '';
assert(starter.includes("@ponchia/annotations/bronto.css") && starter.includes("chart-annotations"),
  'The published copyable quick start must style and mount the rendered SVG');
assert(home.window.document.querySelector('[id="comparison-method"]')?.textContent.includes('chart coordinates'),
  'Document geometry units rather than incorrectly labeling SVG coordinates as CSS pixels');
for (const [path, action] of [
  ['react-incremental', 'Try the editor'],
  ['react-worker', 'Try the Worker demo'],
]) {
  const link = home.window.document.querySelector(
    `.editing-lab a[href="./examples/${path}/"]`,
  );
  assert(link?.textContent?.includes(action),
    `Published interactive editing feature is missing: ${path}`);
}
assert(
  home.window.document.querySelector('meta[property="og:image"]'),
  'Public social preview missing',
);
assert(home.window.document.querySelector('a[href="./docs/getting-started.html"]'),
  'Homepage must lead to the complete first-annotation guide');
for (const destination of ['https://ko-fi.com/ponchia', 'https://brontolotto.observer/']) {
  assert(home.window.document.querySelector(`footer a[href="${destination}"]`),
    `Homepage footer must expose the existing support/maintainer destination: ${destination}`);
}
const chooser = new JSDOM(await readFile(join(target, 'docs/context-quickstart.html'), 'utf8'));
assert(chooser.window.document.querySelector('a[href="../examples/react-incremental/"]'),
  'Guide example links must open the live demonstration, not a GitHub blob directory');
chooser.window.close();
for (const [demo, excerpt] of [['react-basic', 'const initialAnnotations'], ['mermaid-basic', 'prepareMermaidAnnotations(']]) {
  const { window } = new JSDOM(await readFile(join(target, 'examples', demo, 'index.html'), 'utf8'));
  const { document } = window;
  assert.equal(document.querySelectorAll('.demo-intro h1').length, 1, demo);
  assert(document.querySelector('.demo-intro code')?.textContent.includes(excerpt), demo);
  window.close();
}
const catalog = new JSDOM(await readFile(join(target, 'examples/index.html'), 'utf8'));
assert.equal(catalog.window.document.querySelectorAll('.doc-card a[href^="https://github.com/Ponchia/bronto-annotations/tree/main/examples/"]').length, 11,
  'Every demo card must provide its source and setup instructions');
catalog.window.close();
home.window.close();
const index = new JSDOM(
  await readFile(join(target, 'docs/index.html'), 'utf8'),
);
assert(
  index.window.document.querySelectorAll('[data-doc-card]').length >= 25,
  'Documentation index should link to all authored docs',
);
assert(
  index.window.document
    .querySelector('[data-doc-card] h2')
    ?.textContent?.includes('Start here'),
  'Maintained first-user guides must lead the documentation index',
);
index.window.close();
const privacyNotice = await readFile(join(target, 'privacy/index.html'), 'utf8');
assert.equal(privacyNotice.includes('Intermediate observations are removed after daily aggregation'), audienceConfig.enabled);
assert.equal(privacyNotice.includes('currently use Cloudflare Web Analytics'), !audienceConfig.enabled);
const sitemap = await readFile(join(target, 'sitemap.xml'), 'utf8');
const measuredPaths = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)]
  .map((match) => new URL(match[1]).pathname)
  .filter((path) => !['/bronto-annotations/privacy/', '/bronto-annotations/first-annotation/'].includes(path));
assert.deepEqual([...audienceConfig.paths].sort(), measuredPaths.sort(),
  'Public measurement paths must exclude privacy and the downloadable first annotation');
assert.equal(
  createHash('sha256').update(await readFile(join(target, 'audience-client.js'))).digest('hex'),
  'c619357d0aca700c77f21797b3df8986666992e94f99e8f5682a776ca5eec891',
  'Keep the reviewed restricted client byte-identical',
);

assert(sitemap.includes(hostname + 'docs/context-quickstart.html'));
assert(sitemap.includes(hostname + 'examples/svg-basic/'));
for (const name of imageNames) {
  const s = await stat(join(target, 'media', name + '.jpg'));
  assert(s.size > 10_000, 'Example image unexpectedly small: ' + name);
}
console.log(
  'Public Pages verified: ' +
    pages.length +
    ' HTML pages, ' +
    links +
    ' internal links (' + fragmentLinks.length + ' checked fragments), twelve compiled examples, docs search, social assets and a live engine playground.',
);

const firstUse = new JSDOM(await readFile(join(target, 'first-annotation/index.html'), 'utf8'));
const firstUseHtml = firstUse.window.document;
assert.equal(firstUseHtml.querySelector('main')?.dataset.packageVersion, '0.9.2');
assert(firstUseHtml.querySelector('a[download="first-annotation.html"]'));
assert(firstUseHtml.querySelector('#controls[hidden]'));
assert(firstUseHtml.querySelector('noscript'));
assert(firstUseHtml.querySelector('#status[role="status"]'));
assert.match(firstUseHtml.querySelector('script[type="module"]').textContent, /annotations@0\.9\.2\/dist\/index\.js/);
assert.doesNotMatch(firstUseHtml.documentElement.outerHTML, /cloudflareinsights|audience-/);
assert.equal(firstUseHtml.querySelectorAll('[href^="../"], [src^="../"]').length, 0,
  'The downloaded example must not depend on parent directories');
firstUse.window.close();
