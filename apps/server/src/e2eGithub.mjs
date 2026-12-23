// Fake api.github.com / github.com. Logs one line per request with the account it was made for.
import https from 'node:https'; import http from 'node:http'; import fs from 'node:fs';
const DIR = process.env.RIG_DIR; const LOG = DIR + '/requests.jsonl';
const log = (o) => fs.appendFileSync(LOG, JSON.stringify({ t: Date.now(), ...o }) + '\n');
const state = {}; // account -> { done, total, perTick }
const streams = {};
const prs = {}; const prOf = (a, n) => (prs[a + '/' + n] ??= {});
const mergeNow = (a, n, by) => { Object.assign(prOf(a, n), { by, at: new Date().toISOString() }); log({ acct: a, k: 'merged', n, by }); };
const of = (a) => (state[a] ??= { done: 3, total: 3 });
const iso = '2026-12-01T00:00:00Z';
const actor = { __typename: 'User', id: 'U1', login: 'demo', name: 'Demo', avatarUrl: 'https://avatars.githubusercontent.com/u/1' };
const conn = (nodes = []) => ({ nodes, totalCount: nodes.length, filteredCount: 0, pageInfo: { hasNextPage: false, endCursor: null, hasPreviousPage: false, startCursor: null } });
const T = (n) => `2026-12-22T0${n}:00:00Z`;
const bot = (login) => ({ __typename: 'Bot', id: login, login, avatarUrl: 'https://avatars.githubusercontent.com/u/2' });
const rv = (state, who = 'review-bot', writer = true, isMinimized = false) => ({ state, who, writer, isMinimized });
const A = 'APPROVED', C = 'COMMENTED', X = 'CHANGES_REQUESTED', D = 'DISMISSED';
const HR = 'https://github.com/acme/widgets/actions/runs/1';
const c = (name, st, job, req) => ({ name, st, job, req });
const H = 'held';
const STAGES = { 1: [[c('test','ok')]],
 21: [[c('test','ok',0,1), c('lint','run'), c('deploy',H,2)], [c('test','ok',0,1), c('deploy',H,2)]],
 22: [[c('test','ok',0,1), c('deploy','run',2)], [c('test','ok',0,1), c('deploy',H,2)]],
 31: [[c('test','run',0,1), c('lint','run'), c('deploy',H,2)], [c('test','ok',0,1), c('lint','run'), c('deploy',H,2)]],
 32: [[c('test','run',0,1), c('lint','run'), c('deploy',H,2,1)], [c('test','ok',0,1), c('lint','run'), c('deploy',H,2,1)]],
 41: [[c('deploy',H,2)], [c('test','run'), c('deploy',H,2)], [c('test','ok'), c('deploy',H,2)]],
 51: [[c('test','ok')], Object.assign([c('test','ok'), c('deploy',H,2)], { moved: true })],
 61: [[c('deploy',H,2)], [c('test','ok'), c('deploy',H,2), c('preview',H,3)]],
 71: [[c('test','ok',0,1), c('deploy',H,2)], [c('test','ok',0,1)], [c('test','ok',0,1), c('deploy','ok',2)]],
 42: [[c('test','bad'), c('deploy',H,2)], [c('test','run'), c('deploy',H,2)], [c('test','ok'), c('deploy',H,2)]] };
let stage = 0;
const TITLES = { 1: 'Watch saved by main', 21: 'Optional lint goes away', 22: 'Optional deploy turns into a hold', 31: 'Required test passes, lint still runs', 32: 'Required deploy is held', 41: 'CI registers after the hold', 42: 'Failed test is fixed during the hold', 51: 'Push whose CI is done at the first look', 61: 'Test passes as a second deploy is held', 71: 'One read misses the hold' };
const CASES = Object.fromEntries(Object.entries(TITLES).map(([n, t]) => [n, [t, []]]));
const HEAD = fs.readFileSync(DIR + '/head-oid', 'utf8').trim();
import { spawn } from 'node:child_process';
const reviewsOf = (n) => (CASES[n]?.[1] ?? []).map((r, i) => ({ __typename: 'PullRequestReview', id: `RV${n}-${i}`, state: r.state, isMinimized: r.isMinimized, writer: r.writer, author: bot(r.who), submittedAt: T(i + 1), createdAt: T(i + 1), body: '', url: '', lastEditedAt: null, reactionGroups: [] }));
const newest = (list) => [...new Map(list.map((r) => [r.author.login, r])).values()];
// As observed on github.com: latestReviews is each reviewer's newest review of any state;
// latestOpinionatedReviews is each writer's newest verdict, less a dismissed one.
const reviewFields = (n) => ({
  latestReviews: () => conn(newest(reviewsOf(n))),
  latestOpinionatedReviews: () => conn(newest(reviewsOf(n).filter((r) => r.writer && r.state !== C)).filter((r) => r.state !== D)),
  reviews: (a) => conn(reviewsOf(n).filter((r) => !a.states || a.states.includes(r.state)).slice(-(a.last ?? 100))),
});
function pr(acct, owner, name, number) {
  const list = STAGES[number] ?? STAGES[1]; const now = list[Math.min(stage, list.length - 1)]; const oid = now.moved ? 'c'.repeat(40) : HEAD;
  const runs = now.map((k) => ({ __typename: 'CheckRun', name: k.name, status: { ok: 'COMPLETED', bad: 'COMPLETED', action: 'COMPLETED', run: 'IN_PROGRESS', held: 'WAITING' }[k.st], conclusion: { ok: 'SUCCESS', bad: 'FAILURE', action: 'ACTION_REQUIRED' }[k.st] ?? null, startedAt: iso, completedAt: ['run', 'held'].includes(k.st) ? null : iso, detailsUrl: k.job ? HR + '/job/' + k.job : null, checkSuite: { workflowRun: k.job ? { event: 'pull_request', runNumber: 1, workflow: { id: 'W1', name: 'Deploy' } } : null }, isRequired: Boolean(k.req), pendingDeploymentRequest: k.st === 'held' ? { reviewers: { totalCount: 1 } } : null }));
  const by = {}; for (const r of runs) { const k = r.conclusion ?? r.status; by[k] = (by[k] ?? 0) + 1; }
  const counts = Object.entries(by).map(([state, count]) => ({ state, count })); const running = runs.some((r) => !r.conclusion);
  const rollup = { state: running ? 'PENDING' : 'SUCCESS', contexts: { ...conn(runs), checkRunCountsByState: counts, statusContextCountsByState: [] } };
  const m = prOf(acct, number); const mg = m.by ? { state: 'MERGED', mergedAt: m.at, closedAt: m.at, updatedAt: m.at, mergedBy: { ...actor, login: m.by, name: m.by }, mergeCommit: { oid: 'd'.repeat(40), abbreviatedOid: 'ddddddd' }, mergeable: 'UNKNOWN', mergeStateStatus: 'UNKNOWN' } : {};
  return { __typename: 'PullRequest', isMergeQueueEnabled: false, repository: { id: 'REPO', name, nameWithOwner: `${owner}/${name}` }, id: `PR${number}`, number, title: CASES[number]?.[0] ?? `Change ${number}`, url: `https://github.com/${owner}/${name}/pull/${number}`, body: '', state: 'OPEN', isDraft: false, mergeable: 'MERGEABLE', mergeStateStatus: 'CLEAN', reviewDecision: null, additions: 1, deletions: 0, changedFiles: 1, createdAt: iso, updatedAt: iso, mergedAt: null, mergeCommit: null, mergedBy: null, closedAt: null, headRefName: 'feat/x', baseRefName: 'main', headRefOid: oid, isCrossRepository: false, maintainerCanModify: true, headRepositoryOwner: { __typename: 'User', login: owner }, headRepository: { name, nameWithOwner: `${owner}/${name}`, viewerPermission: 'WRITE' }, headRef: { id: 'R1' }, author: actor, autoMergeRequest: null, viewerCanUpdate: true, viewerDidAuthor: true, viewerCanUpdateBranch: false, isInMergeQueue: false, mergeQueueEntry: null, reviewRequests: conn(), labels: conn(), comments: conn(), ...reviewFields(number), statusCheckRollup: rollup, reviewThreads: conn(), timelineItems: conn(), commits: conn([{ commit: { oid, statusCheckRollup: rollup } }]), stack: null, stackEntry: null, baseRef: { compare: { behindBy: 0 }, rules: conn(), refUpdateRule: null, target: { oid: 'b'.repeat(40) } }, ...mg };
}
// Just enough GraphQL: aliases, arguments, fragments, @include/@skip.
function parse(src) {
  const T = src.match(/"(?:[^"\\]|\\.)*"|\.\.\.|[A-Za-z_]\w*|\$\w+|-?\d+|[{}()\[\]:!=@|]/g); let i = 0; const peek = () => T[i]; const next = () => T[i++];
  const value = () => { const t = next(); if (t === '[') { const a = []; while (peek() !== ']') a.push(value()); next(); return a; } if (t === '{') { const o = {}; while (peek() !== '}') { const k = next(); next(); o[k] = value(); } next(); return o; } if (t[0] === '$') return { $: t.slice(1) }; if (t[0] === '"') return JSON.parse(t); if (/^-?\d/.test(t)) return +t; if (t === 'true') return true; if (t === 'false') return false; if (t === 'null') return null; return t; };
  const args = () => { const o = {}; if (peek() === '(') { next(); while (peek() !== ')') { const k = next(); next(); o[k] = value(); } next(); } return o; };
  const dirs = () => { const d = []; while (peek() === '@') { next(); const n = next(); d.push([n, args()]); } return d; };
  const set = () => { next(); const out = []; while (peek() !== '}') { if (peek() === '...') { next(); if (peek() === 'on') { next(); const on = next(); const d = dirs(); out.push({ on, d, s: set() }); } else if (peek() === '@' || peek() === '{') { const d = dirs(); out.push({ d, s: set() }); } else { const f = next(); out.push({ f, d: dirs() }); } } else { let n = next(), a = n; if (peek() === ':') { next(); n = next(); } const g = args(); const d = dirs(); out.push({ n, a, g, d, s: peek() === '{' ? set() : null }); } } next(); return out; };
  const doc = { frags: {} };
  while (i < T.length) { const k = next(); if (k === 'fragment') { const n = next(); next(); const on = next(); doc.frags[n] = { on, s: set() }; } else if (k === '{') { i--; doc.op = set(); } else { doc.kind = k; if (/^\w/.test(peek()) ) doc.name = next(); while (peek() !== '{') next(); doc.op = set(); } }
  return doc;
}
const missing = new Set();
function run(doc, vars, root) {
  const val = (v) => v && typeof v === 'object' && '$' in v ? vars[v.$] : v;
  const go = (sel, obj, out) => { for (const x of sel) { if ((x.d ?? []).some(([n, a]) => (n === 'include') !== Boolean(val(a.if)))) continue;
    if (x.f || !x.n) { const fr = x.f ? doc.frags[x.f] : x; if (fr.on && obj.__typename && ['User', 'Bot', 'Team', 'CheckRun', 'StatusContext', 'Mannequin', 'Organization'].includes(fr.on) && fr.on !== obj.__typename) continue; go(fr.s, obj, out); continue; }
    let v = obj[x.n]; if (typeof v === 'function') v = v(Object.fromEntries(Object.entries(x.g).map(([k, a]) => [k, val(a)])));
    if (v === undefined && x.n === '__typename') v = 'Object';
    if (v === undefined) { missing.add(x.n); v = null; }
    const one = (y) => y && x.s ? go(x.s, y, {}) : y; const r = Array.isArray(v) ? v.map(one) : one(v);
    out[x.a] = r && out[x.a] && !Array.isArray(r) && typeof r === 'object' ? { ...out[x.a], ...r } : Array.isArray(r) && Array.isArray(out[x.a]) ? r.map((e, j) => e && typeof e === 'object' ? { ...out[x.a][j], ...e } : e) : r; } return out; };
  return go(doc.op, root, {});
}
const tls = { key: fs.readFileSync(DIR + '/srv.key'), cert: fs.readFileSync(DIR + '/srv.crt') };
https.createServer(tls, async (req, res) => {
  if (req.url.startsWith('/acme/widgets.git')) {
    const u = new URL(req.url, 'https://x'); log({ k: 'git', op: req.method + ' ' + u.pathname });
    const p = spawn('git', ['http-backend'], { env: { ...process.env, GIT_PROJECT_ROOT: DIR + '/srv', GIT_HTTP_EXPORT_ALL: '1', PATH_INFO: u.pathname, QUERY_STRING: u.search.slice(1), REQUEST_METHOD: req.method, CONTENT_TYPE: req.headers['content-type'] ?? '', HTTP_CONTENT_ENCODING: req.headers['content-encoding'] ?? '', GIT_PROTOCOL: req.headers['git-protocol'] ?? '' } });
    req.pipe(p.stdin); const out = []; p.stdout.on('data', (c) => out.push(c));
    p.on('close', () => { const b = Buffer.concat(out); const i = b.indexOf('\r\n\r\n'); const h = Object.fromEntries(b.subarray(0, i).toString().split('\r\n').map((l) => l.split(/: (.*)/).slice(0, 2))); const st = parseInt(h.Status ?? '200'); delete h.Status; res.writeHead(st, h); res.end(b.subarray(i + 4)); });
    return;
  }
  let raw = ''; for await (const c of req) raw += c;
  const token = (req.headers.authorization ?? '').replace(/^(bearer|token) /i, ''); const acct = token.replace(/^gh[ou]_/, '') || 'anon';
  const head = { 'content-type': 'application/json', 'x-ratelimit-limit': '5000', 'x-ratelimit-remaining': '4900', 'x-ratelimit-used': '100', 'x-ratelimit-reset': String(Math.floor(Date.now() / 1000) + 3600), 'x-ratelimit-resource': req.url === '/graphql' ? 'graphql' : 'core' };
  const send = (c, o) => { res.writeHead(c, head); res.end(o === undefined ? '' : JSON.stringify(o)); };
  if (req.url === '/graphql') {
    const b = JSON.parse(raw); let doc; try { doc = parse(b.query); } catch (e) { log({ acct, k: 'parse-error', e: String(e) }); return send(500, {}); }
    const before = missing.size;
    if (/mergePullRequest/.test(b.query) && doc.kind === 'mutation') {
      const n = Number(JSON.stringify(b.variables).match(/PR(\d+)/)[1]); const plan = prOf(acct, n).plan ?? {}; log({ acct, k: 'merge-call', n });
      if (plan.fail) return send(200, { data: { mergePullRequest: null }, errors: [{ type: 'UNPROCESSABLE', path: ['mergePullRequest'], message: 'Required status check is missing' }] });
      if (plan.other) setTimeout(() => mergeNow(acct, n, 'maintainer'), 1000); else mergeNow(acct, n, 'demo');
      setTimeout(() => { log({ acct, k: 'merge-answer', n, ok: !plan.other }); plan.other ? send(200, { data: { mergePullRequest: null }, errors: [{ type: 'UNPROCESSABLE', path: ['mergePullRequest'], message: 'Pull request is already merged' }] }) : send(200, { data: run(doc, b.variables, { mergePullRequest: { clientMutationId: null, pullRequest: pr(acct, 'acme', 'widgets', n) } }) }); }, plan.hold ?? 0); return; }
    const data = run(doc, b.variables ?? {}, { rateLimit: { cost: 1 }, viewer: { ...actor, databaseId: 1 }, nodes: () => [], repository: (a) => ({ id: 'REPO', name: a.name, nameWithOwner: `${a.owner}/${a.name}`, url: `https://github.com/${a.owner}/${a.name}`, isPrivate: false, viewerPermission: 'WRITE', mergeCommitAllowed: true, squashMergeAllowed: true, rebaseMergeAllowed: true, autoMergeAllowed: false, defaultBranchRef: { name: 'main' }, ref: null, pullRequest: (p) => pr(acct, a.owner, a.name, p.number), pullRequests: () => conn(Object.keys(CASES).map((n) => pr(acct, 'acme', 'widgets', +n))) }), search: () => ({ ...conn(Object.keys(CASES).map((n) => pr(acct, 'acme', 'widgets', +n))), issueCount: 1 }) });
    log({ acct, k: 'graphql', reads: ['latestReviews','latestOpinionatedReviews','reviews('].filter((f) => b.query.includes(f)), op: b.operationName ?? doc.name, prs: Object.keys(data).filter((k) => /repository$/.test(k)).length, ...(missing.size > before && { missing: [...missing] }) });
    return send(200, { data });
  }
  const path = req.url.split('?')[0]; log({ acct, k: 'rest', op: `${req.method} ${path.replace(/\d+/g, 'N')}` });
  if (path === '/event-subscriptions' && req.method === 'POST') return of(acct).refuse ? send(403, { message: 'Forbidden' }) : send(201, { id: 1, events_url: 'https://api.github.com/events/' + acct });
  if (path.startsWith('/event-subscriptions/')) return send(204);
  if (path.startsWith('/events/')) { res.writeHead(200, { 'content-type': 'text/event-stream' }); res.write(': hi\n\n'); (streams[acct] ??= new Set()).add(res); const t = setInterval(() => res.write(': ka\n\n'), 10000); res.on('close', () => { clearInterval(t); streams[acct].delete(res); log({ acct, k: 'sse-close' }); }); return; }
  if (path.endsWith('/actions/runs')) return send(200, { total_count: 0, workflow_runs: [] });
  if (path === '/user') return send(200, { id: 1, login: 'demo', name: 'Demo' });
  if (path === '/rate_limit') return send(200, { resources: { core: { limit: 5000, remaining: 4900, used: 100, reset: 2e9 }, graphql: { limit: 5000, remaining: 4900, used: 100, reset: 2e9 } } });
  send(404, { message: 'Not Found' });
}).listen(443, '127.0.0.1', () => console.log('fake ready'));
http.createServer((req, res) => { const u = new URL(req.url, 'http://x'); const a = u.searchParams.get('acct');
  if (u.pathname === '/stage') { stage = Number(u.searchParams.get('n')); log({ k: 'stage', stage }); }
  if (u.pathname === '/set') { Object.assign(of(a), JSON.parse(u.searchParams.get('v'))); log({ acct: a, k: 'set', ...of(a) }); }
  if (u.pathname === '/plan') prOf(a, u.searchParams.get('n')).plan = JSON.parse(u.searchParams.get('v'));
  if (u.pathname === '/merge') mergeNow(a, u.searchParams.get('n'), 'maintainer');
  if (u.pathname === '/drop') { for (const s of streams[a] ?? []) { s.write('event: github.stream.end\ndata: {"outcome":"subscription_ended"}\n\n'); s.end(); } }
  res.end(JSON.stringify({ state, streams: Object.fromEntries(Object.entries(streams).map(([k, v]) => [k, v.size])) })); }).listen(8099, '127.0.0.1');
