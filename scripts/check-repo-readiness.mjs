import assert from 'node:assert/strict';
import { access, readFile } from 'node:fs/promises';
import { writeLine } from './log.mjs';
import { assertImmutableAction, assertMatchingPlaywrightImage } from './workflow-action-pin.mjs';

const pkg = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'));
const lock = JSON.parse(await readFile(new URL('../package-lock.json', import.meta.url), 'utf8'));
const verification = await read('docs/verification.md');
const changelog = await read('CHANGELOG.md');
const contributing = await read('CONTRIBUTING.md');
const security = await read('SECURITY.md');
const releaseDocs = await read('docs/release.md');
const releaseDecisions = await read('docs/public-release-decisions.md');
const canaryDocs = await read('docs/canary-release.md');
const canaryPublishReport = await read('docs/canary-publish-report.md');
const ci = await read('.github/workflows/ci.yml');
const release = await read('.github/workflows/release.yml');
const canary = await read('.github/workflows/canary.yml');
const codeql = await read('.github/workflows/codeql.yml');
const codeqlConfig = await read('.github/codeql/codeql-config.yml');
const dependencyReview = await read('.github/workflows/dependency-review.yml');
const scorecard = await read('.github/workflows/scorecard.yml');
assertImmutableAction(scorecard, 'ossf/scorecard-action', '.github/workflows/scorecard.yml');
const dependabot = await read('.github/dependabot.yml');
const prTemplate = await read('.github/pull_request_template.md');
const bugTemplate = await read('.github/ISSUE_TEMPLATE/bug_report.yml');
const featureTemplate = await read('.github/ISSUE_TEMPLATE/feature_request.yml');
const codeowners = await read('.github/CODEOWNERS');
const securityAutomationDocs = await read('docs/security-automation.md');
const pagesWorkflow = await read('.github/workflows/pages.yml');

const crossBrowser = await read('.github/workflows/cross-browser.yml');
const playwrightVersion = lock.packages?.['node_modules/playwright']?.version;
assert.equal(pkg.devDependencies?.playwright, playwrightVersion,
  'Playwright must be exact-pinned with its cross-browser image');
assert.equal(lock.packages?.['node_modules/playwright-core']?.version, playwrightVersion,
  'Playwright and playwright-core must stay aligned');
assertMatchingPlaywrightImage(crossBrowser, playwrightVersion, 'Cross-browser qualification');

assert.notEqual(pkg.version, '0.0.0', 'package version must be release-shaped, not 0.0.0');
assert.equal(lock.version, pkg.version, 'package-lock root version must match package.json');
assert.equal(lock.packages?.['']?.version, pkg.version, 'package-lock package version must match package.json');
assert.equal(pkg.private, false, 'package must remain publishable for the public npm release');
assert.equal(pkg.repository?.type, 'git', 'package must declare git repository metadata');
assert.equal(pkg.repository?.url, 'git+https://github.com/Ponchia/bronto-annotations.git');
assert.equal(pkg.homepage, 'https://docs.zeno.observer/bronto-annotations/');
assert.equal(pkg.bugs?.url, 'https://github.com/Ponchia/bronto-annotations/issues');
assert.equal(pkg.publishConfig?.access, 'public', 'scoped package publish access must be explicit');
assert.equal(pkg.publishConfig?.provenance, true, 'npm provenance must be explicit');
assert.match(pkg.engines?.node ?? '', /^>=20\./, 'package must document the Node support floor');
assert.match(pkg.packageManager ?? '', /^npm@\d+\.\d+\.\d+$/, 'package must pin the package manager family/version');

for (const keyword of [
  'annotations',
  'svg',
  'react',
  'vega',
  'mermaid',
  'd2',
  'react-flow',
  'data-visualization',
  'diagram',
  'layout'
]) {
  assert.ok(pkg.keywords?.includes(keyword), `package keywords must include ${keyword}`);
}

assert.equal(pkg.scripts?.['test:repo'], 'node scripts/check-repo-readiness.mjs');
assert.equal(pkg.scripts?.['test:release'], 'node scripts/check-release.mjs');
assert.equal(pkg.scripts?.['test:security-automation'], 'node scripts/check-security-automation.mjs');
assert.ok(pkg.scripts?.check?.includes('npm run test:repo'), 'npm run check must include test:repo');
assert.ok(pkg.scripts?.check?.includes('npm run test:site'), 'npm run check must verify the published Pages build');
for (const marker of [
  'workflow_run:', "workflows: ['CI']", 'ref: main',
  'upload-pages-artifact', 'deploy-pages',
  // Mutable Pages deployments must never leave obsolete environment-gated
  // builds blocking current protected-main publication.
  'group: annotations-pages', 'cancel-in-progress: true',
  'Confirm this CI run targets the exact current main commit'
]) {
  assertIncludes(pagesWorkflow, marker, '.github/workflows/pages.yml');
}
// Pages is already enabled. Only the deployment job may mutate it; the
// source build must never request repository/bootstrap write permission.
assert.ok(!/^\s*enablement:\s*true\s*$/m.test(pagesWorkflow), 'Pages must not bootstrap site enablement during a build');
assertReadOnly(pagesWorkflow.split('\njobs:')[0], 'Pages defaults');
const pagesBuild = workflowJob(pagesWorkflow, 'build');
const pagesDeploy = workflowJob(pagesWorkflow, 'deploy');
assertIncludes(pagesBuild, '      pages: read', 'Pages build permissions');
assertIncludes(pagesBuild, '      contents: read', 'Pages build permissions');
assertReadOnly(pagesBuild, 'Pages build');
assertIncludes(pagesDeploy, '      pages: write', 'Pages deployment permissions');
assertIncludes(pagesDeploy, '      id-token: write', 'Pages deployment permissions');

// Canary verification/packing and registry smoke cannot publish. Only the
// protected-main archive publisher gets package-write permission.
assertReadOnly(canary.split('\njobs:')[0], 'Canary defaults');
assertReadOnly(workflowJob(canary, 'github-packages'), 'Canary verification');
const canaryPublish = workflowJob(canary, 'publish');
const canarySmoke = workflowJob(canary, 'smoke');
assertIncludes(canaryPublish, '    needs: [github-packages, publishing-tooling]', 'Canary publisher must wait for both the verified build and tooling audit');
assertIncludes(canaryPublish, "github.repository == 'Ponchia/bronto-annotations'", 'Canary publisher');
assertIncludes(canaryPublish, "github.ref == 'refs/heads/main'", 'Canary publisher');
assertIncludes(canaryPublish, '      packages: write', 'Canary publisher permissions');
assertIncludes(canaryPublish, '--ignore-scripts', 'Canary archive publisher');
assertIncludes(canarySmoke, '      packages: read', 'Canary smoke permissions');
assertReadOnly(canarySmoke, 'Canary registry smoke');

for (const [workflow, action, label] of [
  [ci, 'actions/upload-artifact', 'CI'],
  [codeql, 'github/codeql-action/init', 'CodeQL initialization'],
  [codeql, 'github/codeql-action/analyze', 'CodeQL analysis'],
  [dependencyReview, 'actions/dependency-review-action', 'Dependency Review'],
  [scorecard, 'github/codeql-action/upload-sarif', 'Scorecard upload']
]) assertImmutableAction(workflow, action, label);

assert.ok(pkg.scripts?.check?.includes('npm run test:release'), 'npm run check must include test:release');
assert.ok(pkg.scripts?.check?.includes('npm run test:security-automation'), 'npm run check must include test:security-automation');

for (const path of [
  '.github/workflows/ci.yml',
  '.github/workflows/pages.yml',
  '.github/workflows/release.yml',
  '.github/workflows/canary.yml',
  '.github/workflows/codeql.yml',
  '.github/codeql/codeql-config.yml',
  '.github/workflows/dependency-review.yml',
  '.github/workflows/scorecard.yml',
  '.github/dependabot.yml',
  '.github/CODEOWNERS',
  '.github/pull_request_template.md',
  '.github/ISSUE_TEMPLATE/bug_report.yml',
  '.github/ISSUE_TEMPLATE/feature_request.yml',
  'CHANGELOG.md',
  'CONTRIBUTING.md',
  'SECURITY.md',
  'docs/canary-release.md',
  'docs/canary-publish-report.md',
  'docs/public-release-decisions.md',
  'docs/security-automation.md',
  'docs/release.md'
]) {
  await assertPath(path);
}

for (const term of [
  'pull_request:',
  'branches:',
  '- main',
  'matrix:',
  'node-version:',
  '- 20',
  '- 22',
  'npm ci',
  'npx playwright install --with-deps chromium',
  'npm run check',
  'actions/upload-artifact@',
  '.tmp/screenshots',
  '.tmp-packed-screenshots'
]) {
  assertIncludes(ci, term, '.github/workflows/ci.yml');
}

for (const term of [
  'push:',
  "      - 'v*'",
  'id-token: write',
  'Verify tag commit is on main',
  'Verify tag matches package.json version',
  'npm run check',
  'npm pack --dry-run --json --ignore-scripts',
  'environment: npm-publish',
  'publish --ignore-scripts --provenance --access public --tag "$dist_tag"',
  'dist_tag=next',
  'dist_tag=latest',
  'node scripts/changelog-section.mjs "$REF_NAME"'
]) {
  assertIncludes(release, term, '.github/workflows/release.yml');
}

for (const term of [
  'workflow_dispatch:',
  'packages: write',
  'registry-url: https://npm.pkg.github.com',
  'publish --tag canary --registry https://npm.pkg.github.com',
  'node scripts/smoke-registry-consumer.mjs',
  'NODE_AUTH_TOKEN'
]) {
  assertIncludes(canary, term, '.github/workflows/canary.yml');
}

for (const term of [
  'name: CodeQL',
  'pull_request:',
  'push:',
  'schedule:',
  'workflow_dispatch:',
  'security-events: write',
  'github/codeql-action/init@',
  'languages: javascript-typescript',
  'config-file: ./.github/codeql/codeql-config.yml',
  'queries: security-extended,security-and-quality',
  'github/codeql-action/analyze@'
]) {
  assertIncludes(codeql, term, '.github/workflows/codeql.yml');
}

for (const term of [
  '@ponchia/annotations CodeQL config',
  'query-filters:',
  'js/html-constructed-from-input',
  'escaped SVG string renderers'
]) {
  assertIncludes(codeqlConfig, term, '.github/codeql/codeql-config.yml');
}

for (const term of [
  'name: Dependency Review',
  'pull_request:',
  'pull-requests: read',
  'actions/dependency-review-action@',
  'fail-on-severity: high',
  'warn-only: false'
]) {
  assertIncludes(dependencyReview, term, '.github/workflows/dependency-review.yml');
}

for (const term of [
  'name: Scorecard',
  'branch_protection_rule:',
  'schedule:',
  'id-token: write',
  'security-events: write',
  'results_format: sarif',
  'github/codeql-action/upload-sarif@'
]) {
  assertIncludes(scorecard, term, '.github/workflows/scorecard.yml');
}

for (const term of [
  'package-ecosystem: npm',
  'package-ecosystem: github-actions',
  'optional-peers'
]) {
  assertIncludes(dependabot, term, '.github/dependabot.yml');
}

for (const term of [
  'npm run check',
  'Root import remains free',
  'Product Boundary'
]) {
  assertIncludes(prTemplate, term, '.github/pull_request_template.md');
}

for (const term of [
  'Minimal reproduction',
  'Host surface',
  'Diagnostics'
]) {
  assertIncludes(bugTemplate, term, '.github/ISSUE_TEMPLATE/bug_report.yml');
}

for (const term of [
  'Product boundary check',
  'Proposed API or behavior'
]) {
  assertIncludes(featureTemplate, term, '.github/ISSUE_TEMPLATE/feature_request.yml');
}

assertIncludes(codeowners, '@Ponchia', '.github/CODEOWNERS');

for (const term of [
  '0.1.0 - 2026-06-19',
  'DOM-free annotation models',
  'Repository'
]) {
  assertIncludes(changelog, term, 'CHANGELOG.md');
}

for (const term of [
  'Product Boundaries',
  'npm run check',
  'Adapter Changes',
  'docs/release.md'
]) {
  assertIncludes(contributing, term, 'CONTRIBUTING.md');
}

for (const term of [
  'Reporting a Vulnerability',
  'Security Boundary',
  'Host apps are responsible',
  'private vulnerability reporting'
]) {
  assertIncludes(security, term, 'SECURITY.md');
}

for (const term of [
  'Security Automation',
  'CodeQL',
  'js/html-constructed-from-input',
  'Dependency Review',
  'OpenSSF Scorecard',
  'Dependabot alerts',
  'Secret scanning push protection'
]) {
  assertIncludes(securityAutomationDocs, term, 'docs/security-automation.md');
}

for (const term of [
  'Release Runbook',
  'npm pack --dry-run',
  'Tag-Driven Public Release',
  'Canary / Private Registry',
  'docs/canary-publish-report.md',
  'docs/public-release-decisions.md',
  'npm provenance',
  'Root imports work without optional peers'
]) {
  assertIncludes(releaseDocs, term, 'docs/release.md');
}

for (const term of [
  'Public Release Decisions',
  'Public package name: `@ponchia/annotations`',
  'GitHub owner: `Ponchia`',
  'Package owner/scope: `@ponchia`',
  'Repository for `0.1.x`: `Ponchia/bronto-annotations`',
  'make the repository public',
  'do not rename before `0.1.0`',
  '`publishConfig.access` is `public`',
  'publish --ignore-scripts --provenance --access public --tag "$dist_tag"',
  'npm Trusted Publishing',
  'README headline stays `# @ponchia/annotations`',
  'No separate hosted examples site is required before `0.1.0`'
]) {
  assertIncludes(releaseDecisions, term, 'docs/public-release-decisions.md');
}

assertIncludes(releaseDecisions, pkg.name, 'docs/public-release-decisions.md');
assertIncludes(releaseDecisions, 'Ponchia/bronto-annotations', 'docs/public-release-decisions.md');
assertIncludes(releaseDecisions, '`publishConfig.access` is `public`', 'docs/public-release-decisions.md');

for (const term of [
  'GitHub Packages Canary',
  'gh workflow run canary.yml -f publish=true',
  'docs/canary-publish-report.md',
  'clean registry consumer',
  'npm run test:canary'
]) {
  assertIncludes(canaryDocs, term, 'docs/canary-release.md');
}

for (const term of [
  'Canary Publish Report',
  'Workflow run: `27827132524`',
  '0.1.0-canary.1.e754177',
  'Publish GitHub Packages canary`: success',
  'Smoke registry consumer`: success',
  'Registry consumer smoke verified',
  '@ponchia/annotations@0.1.0-canary.1.e754177'
]) {
  assertIncludes(canaryPublishReport, term, 'docs/canary-publish-report.md');
}

for (const term of [
  'Repository Quality',
  'CI runs `npm run check`',
  'Release publishing is tag-driven',
  'npm-publish',
  'CodeQL',
  'Dependency Review',
  'OpenSSF Scorecard',
  'Security policy'
]) {
  assertIncludes(verification, term, 'docs/verification.md');
}

writeLine('Repository readiness verified: metadata, CI, release, public decisions, templates, lifecycle docs, and package manager policy.');

async function read(path) {
  return readFile(pathUrl(path), 'utf8');
}

async function assertPath(path) {
  try {
    await access(pathUrl(path));
  } catch {
    throw new Error(`Expected repository readiness path to exist: ${path}`);
  }
}

function assertIncludes(text, term, label) {
  assert.ok(text.includes(term), `${label} must include ${JSON.stringify(term)}`);
}

function pathUrl(path) {
  return new URL(`../${path}`, import.meta.url);
}

function assertReadOnly(workflow, label) {
  assert.ok(!/^\s+[\w-]+:\s*write\s*$/m.test(workflow), `${label} must not grant token write permissions`);
}

function workflowJob(workflow, name) {
  const lines = workflow.split('\n');
  const start = lines.indexOf(`  ${name}:`);
  assert.ok(start >= 0, `Expected workflow job ${name}`);
  const remaining = lines.slice(start + 1);
  const end = remaining.findIndex((line) => /^  [\w-]+:$/.test(line));
  return [lines[start], ...(end < 0 ? remaining : remaining.slice(0, end))].join('\n');
}
