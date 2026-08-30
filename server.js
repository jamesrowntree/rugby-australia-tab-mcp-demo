import 'dotenv/config';
import { runAgentLoop } from './agent-loop.js';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import http from 'http';
import fs   from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import jwt from 'jsonwebtoken';
import { STANDARD_QUESTION_VIEWS } from './system-prompt.js';

const MCP_URL   = process.env.MCP_SERVER_URL || 'http://localhost:3927/tableau-mcp';
const MCP_TOKEN = process.env.TEAM_MCP_TOKEN;

// Per-client override for the four "View in Tableau" links, so a client bundle
// can point at its own published views without touching system-prompt.js.
const STANDARD_QUESTION_VIEW_URL_OVERRIDES = {
  setPiece: process.env.TABLEAU_VIEW_SETPIECE_URL,
  territory: process.env.TABLEAU_VIEW_TERRITORY_URL,
  ruckSpeed: process.env.TABLEAU_VIEW_RUCKSPEED_URL,
  pathwayPattern: process.env.TABLEAU_VIEW_PATHWAYPATTERN_URL,
};
const standardQuestionViews = Object.fromEntries(
  Object.entries(STANDARD_QUESTION_VIEWS).map(([key, view]) => [
    key,
    { ...view, url: STANDARD_QUESTION_VIEW_URL_OVERRIDES[key] || view.url },
  ])
);

async function initMcp() {
  // TEAM_MCP_TOKEN is optional — omit the auth header when talking to a local
  // @tableau/mcp-server (started via start-tableau-mcp-local.sh, PAT auth,
  // OAuth disabled). Set it only for a proxied endpoint that expects one.
  const requestInit = MCP_TOKEN
    ? { headers: { Authorization: `Bearer ${MCP_TOKEN}` } }
    : {};
  const transport = new StreamableHTTPClientTransport(new URL(MCP_URL), { requestInit });
  const client = new Client({ name: 'rugby-australia-demo', version: '1.0' }, {});
  await client.connect(transport);
  const { tools } = await client.listTools();
  return { client, tools };
}

let client       = null;
let anthropicTools = [];

// This demo is locked to 2 fixed, pre-published datasources (system-prompt.js
// hardcodes both LUIDs), so the agent calls query-datasource directly and
// skips list-datasources + get-datasource-metadata entirely. The other ~20
// Tableau MCP tools (Pulse, custom views, workbooks, search-content,
// get-view*, etc.) are never called — filtering everything else out of what's
// sent to Claude cuts tool-schema overhead to just query-datasource's own
// ~8.4k tokens, down from ~25k for the full 21-tool catalog.
const ALLOWED_TOOL_NAMES = new Set(['query-datasource']);

async function connectMcp() {
  const mcp = await initMcp();
  client = mcp.client;
  anthropicTools = mcp.tools
    .filter(t => ALLOWED_TOOL_NAMES.has(t.name))
    .map(t => ({ name: t.name, description: t.description, input_schema: t.inputSchema }));
  return mcp;
}

async function callMcpTool(request, resultSchema, options) {
  try {
    return await client.callTool(request, resultSchema, options);
  } catch (err) {
    if (!err.message?.includes('No valid session ID provided')) throw err;
    console.warn('MCP session expired — reconnecting and retrying tool call.');
    await connectMcp();
    return client.callTool(request, resultSchema, options);
  }
}

const mcpClient = {
  callTool: (...args) => callMcpTool(...args),
};

try {
  const mcp = await connectMcp();
  console.log(`MCP connected — ${mcp.tools.length} tools available`);
} catch (err) {
  console.warn(`MCP unavailable at startup: ${err.message}`);
  console.warn('Server starting in degraded mode — tool calls will fail until MCP is reachable.');
}

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT      = parseInt(process.env.PORT || '3928');
const HTML_PATH = path.join(__dirname, 'showcase-website.html');

// ─── Tableau Desktop authoring — lazy, local-only, opt-in ──────────────────
const TABLEAU_DESKTOP_MCP_PATH   = process.env.TABLEAU_DESKTOP_MCP_PATH;
const TABLEAU_DESKTOP_SEED_TWBX  = process.env.TABLEAU_DESKTOP_SEED_TWBX || path.join(__dirname, 'tableau-desktop-seed', 'rugby-au-starter.twbx');
const TABLEAU_DESKTOP_OUTPUT_DIR = process.env.TABLEAU_DESKTOP_OUTPUT_DIR || path.join(__dirname, 'tableau-desktop-output');

let desktopClient = null;

async function getDesktopClient() {
  if (desktopClient) return desktopClient;
  if (!TABLEAU_DESKTOP_MCP_PATH) throw new Error('TABLEAU_DESKTOP_MCP_PATH is not set — see .env.example.');
  const transport = new StdioClientTransport({ command: 'node', args: [TABLEAU_DESKTOP_MCP_PATH] });
  const dtClient = new Client({ name: 'rugby-australia-desktop', version: '1.0' }, {});
  await dtClient.connect(transport);
  desktopClient = dtClient;
  return dtClient;
}

async function callDesktopTool(name, args) {
  const dtClient = await getDesktopClient();
  const result = await dtClient.callTool({ name, arguments: args });
  if (result.isError) throw new Error(result.content?.[0]?.text || `${name} failed`);
  const text = result.content?.[0]?.text ?? '{}';
  try { return JSON.parse(text); } catch { return { raw: text }; }
}

const WALLABIES_LUID   = 'f8d92b79-0b36-4ab9-b9dd-43c2fdf4bb08';
const SUPER_RUGBY_LUID = '73d15377-435b-4330-bfbc-5e4d2eb7f6f0';

// Caption-matching is by regex, not exact string, because the local/seed workbook's
// datasource captions (Tableau's auto-generated "{filename} Extract" names) don't match
// the published Cloud datasource names — same caveat already flagged in Ticket 01/02.
const DATASOURCE_CAPTION_MATCHERS = {
  [WALLABIES_LUID]:   /wallabies/i,
  [SUPER_RUGBY_LUID]: /super.?rugby/i,
};

// Derived-ratio measures already authored as Tableau Desktop calcs (Ticket 02) — recognized
// by the shape of the query that needs them (datasource + a distinctive fragment of the
// calculation formula the chat agent generated), not by matching the question's English text.
// A ratio shape outside this list can't be resolved to a Desktop formula safely, so it falls
// through to the "not supported yet" error below rather than guessing one.
const KNOWN_RATIO_CALCS = [
  {
    datasourceLuid: SUPER_RUGBY_LUID,
    recognize: calc => calc.includes('[Set Piece Result]'),
    calcCaption: 'Set Piece Win Rate',
    formula: "SUM(IF [Set Piece Result] = 'Won Clean' OR [Set Piece Result] = 'Won Contested' THEN 1 ELSE 0 END) / SUM(IF NOT ISNULL([Set Piece Result]) THEN 1 ELSE 0 END)",
    title: 'Set-Piece Win Rate by Team',
  },
  {
    datasourceLuid: SUPER_RUGBY_LUID,
    recognize: calc => calc.includes("'Turnover Won'"),
    calcCaption: 'Turnover To Try Pct',
    formula: "SUM(IF [Chain End State] = 'Try' AND [Chain Start State] = 'Turnover Won' THEN 1 ELSE 0 END) / SUM(IF [Chain End State] = 'Try' THEN 1 ELSE 0 END)",
    title: 'Turnover-to-Try Rate by Team',
  },
];

// Filtered/non-default-aggregation single-field measures already authored as Tableau Desktop
// calcs (Ticket 02) — same reuse-by-signature idea as KNOWN_RATIO_CALCS. A raw measure field's
// column_ref always defaults to a SUM aggregation (there's no per-shelf aggregation override in
// this MCP surface), so any other function (AVG here) needs a calc to be correct, not just to
// carry a filter.
const KNOWN_FILTERED_AGGS = [
  {
    datasourceLuid: WALLABIES_LUID,
    recognize: (fieldCaption, fn) => fn === 'AVG' && fieldCaption === 'Kick Territory Metres',
    calcCaption: 'Avg Kick Territory Metres',
    formula: "AVG(IF [Chain End State] = 'Kick For Territory' AND [Kick Territory Metres] > 0 THEN [Kick Territory Metres] END)",
    title: 'Wallabies Kicking Territory by Season',
  },
  {
    datasourceLuid: WALLABIES_LUID,
    recognize: (fieldCaption, fn) => fn === 'AVG' && fieldCaption === 'Ruck Speed Seconds',
    calcCaption: 'Avg Ruck Speed Seconds',
    formula: 'AVG([Ruck Speed Seconds])',
    title: 'Wallabies Ruck Speed by Opposition',
  },
];

// list-available-fields omits `caption` for some fields (observed for Season, Match Id, Chain
// End/Start State on this datasource) — falls back to the bracketed columnName in that case,
// so caption-matching below doesn't silently miss fields that happen to have no explicit caption.
function fieldCaptionOf(f) {
  return f.caption ?? f.columnName?.replace(/^\[|\]$/g, '');
}

// Translates one query-datasource filter into a Tableau calc boolean expression, or null if
// its shape isn't one this can safely represent yet.
function translateFilterCondition(filter) {
  const fieldCaption = filter?.field?.fieldCaption;
  if (!fieldCaption) return null;
  if (filter.filterType === 'SET' && Array.isArray(filter.values)) {
    const list = filter.values.map(v => `'${String(v).replace(/'/g, "\\'")}'`).join(', ');
    return `[${fieldCaption}] IN (${list})`;
  }
  if (filter.filterType === 'QUANTITATIVE_NUMERICAL') {
    if (filter.quantitativeFilterType === 'MIN' && filter.min != null) return `[${fieldCaption}] >= ${filter.min}`;
    if (filter.quantitativeFilterType === 'MAX' && filter.max != null) return `[${fieldCaption}] <= ${filter.max}`;
    if (filter.quantitativeFilterType === 'ONLY_NON_NULL') return `NOT ISNULL([${fieldCaption}])`;
  }
  return null;
}

// Resolves the turn's actual queryContext (the real query-datasource fields/filters that
// answered the question) into a Tableau Desktop worksheet plan — replaces question-text
// matching entirely. Returns either a plan or a { error } with a clear, honest message.
function resolveWorksheetPlan(queryContext) {
  const datasourceLuid = queryContext?.query?.datasourceLuid;
  const q = queryContext?.query?.query;
  if (!q || !datasourceLuid) {
    return { error: 'This turn didn’t run a data query yet — ask a data question first, then try again.' };
  }

  const fields  = q.fields || [];
  const filters = q.filters || [];
  const dimField = fields.find(f => !f.function && !f.calculation);
  if (!dimField) {
    return { error: 'This question doesn’t have a clear grouping field to build a worksheet from yet.' };
  }

  const calcFields = fields.filter(f => f.calculation);
  // A query can carry several calc fields at once — some genuine ratios, some just
  // intermediate numerators/counts feeding a percentage the LLM computed in prose (not in a
  // calc). Check every calc field against the known-ratio signatures first, rather than
  // guessing which one is "the" ratio from formula shape alone — a query with e.g. four
  // intermediate counts and no literal division can still carry a recognizable one among them.
  const recognizedCalc = calcFields
    .map(f => ({ field: f, known: KNOWN_RATIO_CALCS.find(k => k.datasourceLuid === datasourceLuid && k.recognize(f.calculation)) }))
    .find(x => x.known);
  // Prefer a calc field whose formula is an actual ratio (contains a division) for error
  // attribution when nothing matched — that's the reported measure, not an intermediate count.
  const ratioField = recognizedCalc?.field || calcFields.find(f => f.calculation.includes('/')) || calcFields[0];

  if (ratioField) {
    const known = recognizedCalc?.known;
    if (!known) {
      // Unrecognized ratio — rather than failing outright, propose the query's own calc
      // formula as a starting point (it's already valid Tableau calc syntax: the same
      // bracketed field captions and IF/THEN/SUM grammar Desktop calcs use) and let the
      // caller confirm or edit it before anything is authored in Tableau Desktop.
      const title = `${ratioField.fieldAlias || ratioField.fieldCaption} by ${dimField.fieldCaption}`;
      return {
        proposal: {
          datasourceLuid,
          dimensionCaption: dimField.fieldCaption,
          calcCaption: ratioField.fieldAlias || ratioField.fieldCaption,
          formula: ratioField.calculation,
          title,
        },
      };
    }
    return { datasourceLuid, dimensionCaption: dimField.fieldCaption, calcCaption: known.calcCaption, formula: known.formula, title: known.title };
  }

  const measureField = fields.find(f => f.function);
  if (!measureField) {
    return { error: 'This question doesn’t have a clear measure to build a worksheet from yet.' };
  }

  const known = KNOWN_FILTERED_AGGS.find(k => k.datasourceLuid === datasourceLuid && k.recognize(measureField.fieldCaption, measureField.function));
  if (known) {
    return { datasourceLuid, dimensionCaption: dimField.fieldCaption, calcCaption: known.calcCaption, formula: known.formula, title: known.title };
  }

  const title = `${measureField.function}(${measureField.fieldCaption}) by ${dimField.fieldCaption}`;

  // A plain SUM with no filters needs no calc at all — it matches the default aggregation
  // already baked into the field's column_ref. Anything else (a different aggregation
  // function, and/or filters) needs a small, mechanically-generated calc: not a guessed
  // formula, just the same function/field/filters the query itself already used, translated
  // into Tableau's calc syntax.
  if (measureField.function === 'SUM' && filters.length === 0) {
    return { datasourceLuid, dimensionCaption: dimField.fieldCaption, rawFieldCaption: measureField.fieldCaption, title };
  }

  const conditions = filters.map(translateFilterCondition);
  if (conditions.some(c => !c)) {
    return { error: 'This question’s filters don’t map to a Tableau Desktop calc yet — Tableau Desktop workbook creation can’t safely guess how to represent them.' };
  }
  const inner = conditions.length ? `IF ${conditions.join(' AND ')} THEN [${measureField.fieldCaption}] END` : `[${measureField.fieldCaption}]`;
  const formula = `${measureField.function}(${inner})`;
  const calcCaption = `${measureField.function} ${measureField.fieldCaption}`;
  return { datasourceLuid, dimensionCaption: dimField.fieldCaption, calcCaption, formula, title };
}

const server = http.createServer(async (req, res) => {
  if (req.method === 'GET' && req.url === '/') {
    res.writeHead(200, { 'Content-Type': 'text/html' });
    fs.createReadStream(HTML_PATH).pipe(res);
    return;
  }
  if (req.method === 'GET' && req.url === '/showcase-website.html') {
    res.writeHead(200, { 'Content-Type': 'text/html' });
    fs.createReadStream(HTML_PATH).pipe(res);
    return;
  }
  if (req.method === 'GET' && req.url === '/test-view-image.html') {
    res.writeHead(200, { 'Content-Type': 'text/html' });
    fs.createReadStream(path.join(__dirname, 'test-view-image.html')).pipe(res);
    return;
  }
  if (req.method === 'GET' && req.url === '/api/pulse-token') {
    const clientId = process.env.TABLEAU_CONNECTED_APP_CLIENT_ID;
    const secret   = process.env.TABLEAU_CONNECTED_APP_SECRET;
    const username = process.env.TABLEAU_PULSE_USERNAME;
    if (!clientId || !secret || !username) {
      res.writeHead(503, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Pulse not configured' }));
      return;
    }
    const secretId = process.env.TABLEAU_CONNECTED_APP_SECRET_ID;
    const now      = Math.floor(Date.now() / 1000);
    const token    = jwt.sign(
      { iss: clientId, sub: username, aud: 'tableau',
        exp: now + 300, jti: `${clientId}-${Date.now()}-${Math.random()}`,
        scp: ['tableau:insights:embed'] },
      secret,
      { algorithm: 'HS256', keyid: secretId }
    );
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ token }));
    return;
  }
  if (req.method === 'GET' && req.url === '/api/health') {
    const mcpReady = client !== null;
    res.writeHead(mcpReady ? 200 : 503, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ status: mcpReady ? 'ok' : 'degraded', tools: anthropicTools.length }));
    return;
  }
  if (req.method === 'GET' && req.url === '/api/standard-question-views') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(standardQuestionViews));
    return;
  }
  if (req.method === 'POST' && req.url === '/api/chat') {
    res.writeHead(200, { 'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache', 'Connection': 'keep-alive',
      'Access-Control-Allow-Origin': '*' });
    let body = '';
    req.on('data', d => body += d);
    const ac = new AbortController();
    res.on('close', () => ac.abort());
    req.on('end', async () => {
      if (!client) {
        res.write(`event: error\ndata: ${JSON.stringify({ message: 'MCP proxy unavailable — restart the server once the proxy is reachable.' })}\n\n`);
        res.write('event: done\ndata: {}\n\n');
        res.end();
        return;
      }
      try {
        const { messages } = JSON.parse(body);
        await runAgentLoop({ messages, res, mcpClient, tools: anthropicTools, signal: ac.signal });
      } catch (err) {
        if (err.name !== 'AbortError') {
          res.write(`event: error\ndata: ${JSON.stringify({ message: err.message })}\n\n`);
          res.write('event: done\ndata: {}\n\n');
        }
      }
      res.end();
    });
    return;
  }
  if (req.method === 'GET' && req.url.startsWith('/assets/')) {
    const filePath  = path.join(__dirname, req.url);
    const assetsRoot = path.join(__dirname, 'assets');
    if (!filePath.startsWith(assetsRoot + path.sep)) {
      res.writeHead(403); res.end();
      return;
    }
    const ext  = path.extname(req.url).toLowerCase();
    const mime = { '.jpg': 'image/jpeg', '.png': 'image/png', '.svg': 'image/svg+xml' }[ext] || 'application/octet-stream';
    try {
      const stat = await fs.promises.stat(filePath);
      if (!stat.isFile()) throw new Error();
      res.writeHead(200, { 'Content-Type': mime });
      fs.createReadStream(filePath).pipe(res);
    } catch {
      res.writeHead(404); res.end();
    }
    return;
  }
  if (req.method === 'GET' && req.url.startsWith('/api/view-image')) {
    const params = new URL(req.url, 'http://localhost').searchParams;
    const viewId = params.get('viewId');
    res.writeHead(200, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
    if (!client) { res.end(JSON.stringify({ error: 'MCP unavailable' })); return; }
    if (!viewId) { res.end(JSON.stringify({ error: 'viewId required' })); return; }
    try {
       const imgResult = await callMcpTool({
        name: 'get-view-image',
        arguments: { viewId, format: 'PNG', width: 1200, height: 750 },
      });
      if (imgResult.isError) {
        const detail = imgResult.content?.[0]?.text ?? 'Unknown MCP error';
        res.end(JSON.stringify({ error: `Tableau MCP error: ${detail}` })); return;
      }
      const png = imgResult.content?.[0]?.data ?? '';
      const pngText = imgResult.content?.[0]?.text ?? '';
      console.log('[/api/view-image] Response type:', typeof png, 'Length:', png?.length, 'Has text:', !!pngText, 'Text preview:', pngText?.substring(0, 100));
      if (!png) { res.end(JSON.stringify({ error: 'No image returned' })); return; }
      res.end(JSON.stringify({ src: `data:image/png;base64,${png}` }));
    } catch (err) {
      res.end(JSON.stringify({ error: err.message }));
    }
    return;
  }

  if (req.method === 'GET' && req.url === '/api/tableau-desktop/health') {
    try {
      const data = await callDesktopTool('list-instances', {});
      const ready = Array.isArray(data.instances) && data.instances.length > 0;
      res.writeHead(ready ? 200 : 503, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ status: ready ? 'ok' : 'no-instance', instances: data.instances ?? [] }));
    } catch (err) {
      res.writeHead(503, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ status: 'error', message: err.message }));
    }
    return;
  }

  if (req.method === 'POST' && req.url === '/api/tableau-desktop/create-workbook') {
    res.writeHead(200, { 'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache', 'Connection': 'keep-alive',
      'Access-Control-Allow-Origin': '*' });
    const send = (event, data) => res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    let body = '';
    req.on('data', d => body += d);
    req.on('end', async () => {
      try {
        const { queryContext, queryContexts, approvedPlan } = JSON.parse(body);
        let plan;
        if (approvedPlan) {
          // The caller already confirmed (and possibly edited) a proposed formula from a
          // prior call to this same endpoint — skip re-resolving and build from it directly.
          plan = approvedPlan;
        } else {
          // A turn can run more than one query-datasource call (e.g. a cross-datasource
          // question) — try each in the order it was captured and use the first one that
          // resolves to a real plan, rather than only ever looking at the last call.
          const candidates = queryContexts?.length ? queryContexts : (queryContext ? [queryContext] : []);
          if (!candidates.length) {
            send('error', { message: 'This turn didn’t run a data query yet — ask a data question first, then try again.' });
            send('done', {});
            res.end();
            return;
          }
          let proposal = null, firstError = null;
          for (const qc of candidates) {
            const attempt = resolveWorksheetPlan(qc);
            if (!attempt.error && !attempt.proposal) { plan = attempt; break; }
            if (attempt.proposal && !proposal) proposal = attempt.proposal;
            if (attempt.error && !firstError) firstError = attempt.error;
          }
          if (!plan) {
            if (proposal) {
              // Unrecognized ratio, but a reasonable guess exists — show it and stop short
              // of authoring anything until the caller confirms (or edits and confirms).
              send('proposal', proposal);
              send('done', {});
              res.end();
              return;
            }
            send('error', { message: firstError || 'Could not resolve a worksheet plan for this question.' });
            send('done', {});
            res.end();
            return;
          }
        }

        send('trace', { status: 'calling', tool: 'list-instances', text: 'Checking Tableau Desktop…' });
        const instancesData = await callDesktopTool('list-instances', {});
        if (!instancesData.instances?.length) {
          send('trace', { status: 'error', tool: 'list-instances', text: 'No running Tableau Desktop instance found' });
          send('error', { message: 'Tableau Desktop is not reachable. Open Tableau Desktop with a workbook window and try again.' });
          send('done', {});
          res.end();
          return;
        }
        const session = instancesData.instances[0].sessionId;
        send('trace', { status: 'ok', tool: 'list-instances', text: `Found Tableau Desktop (session ${session})` });

        const captionMatcher = DATASOURCE_CAPTION_MATCHERS[plan.datasourceLuid];
        send('trace', { status: 'calling', tool: 'list-workbook-datasources', text: 'Checking connected datasources…' });
        let dsData = await callDesktopTool('list-workbook-datasources', { session });
        let datasources = dsData.datasources ?? [];
        let hasSeedData = datasources.some(d => /wallabies/i.test(d.caption)) && datasources.some(d => /super.?rugby/i.test(d.caption));
        if (!hasSeedData) {
          send('trace', { status: 'calling', tool: 'open-file', text: 'Opening the starter workbook…' });
          await callDesktopTool('open-file', { filePath: TABLEAU_DESKTOP_SEED_TWBX, session });
          dsData = await callDesktopTool('list-workbook-datasources', { session });
          datasources = dsData.datasources ?? [];
          hasSeedData = datasources.some(d => /wallabies/i.test(d.caption)) && datasources.some(d => /super.?rugby/i.test(d.caption));
        }
        if (!hasSeedData) {
          send('error', { message: 'Could not find the Wallabies/Super Rugby datasources in the open Tableau Desktop workbook.' });
          send('done', {});
          res.end();
          return;
        }
        send('trace', { status: 'ok', tool: 'list-workbook-datasources', text: 'Starter datasources connected' });

        const targetDs = datasources.find(d => captionMatcher.test(d.caption));
        if (!targetDs) {
          send('error', { message: 'Could not find the matching datasource in the open Tableau Desktop workbook.' });
          send('done', {});
          res.end();
          return;
        }

        send('trace', { status: 'calling', tool: 'list-available-fields', text: 'Resolving fields…' });
        let fieldsData = await callDesktopTool('list-available-fields', { session, verbosity: 'full' });
        let fields  = fieldsData.fields ?? [];
        let dimField = fields.find(f => f.datasource === targetDs.id && fieldCaptionOf(f) === plan.dimensionCaption);
        if (!dimField) {
          send('error', { message: `Could not resolve the "${plan.dimensionCaption}" field for this worksheet.` });
          send('done', {});
          res.end();
          return;
        }

        // Some fields the query grouped by (e.g. a numeric Season) are continuous measures in
        // Tableau, not discrete dimensions — the ranking-ordered-bar template's categorical slot
        // rejects those. Reuse or author a "<caption> (Discrete)" string wrapper, same fix Ticket
        // 02 already applied by hand for Season.
        if (dimField.role !== 'dimension') {
          const discreteCaption = `${plan.dimensionCaption} (Discrete)`;
          let discreteField = fields.find(f => f.datasource === targetDs.id && fieldCaptionOf(f) === discreteCaption);
          if (!discreteField) {
            send('trace', { status: 'calling', tool: 'author-calc', text: `Creating "${discreteCaption}"…` });
            await callDesktopTool('author-calc', {
              caption: discreteCaption,
              formula: `STR([${plan.dimensionCaption}])`,
              datatype: 'string',
              role: 'dimension',
              datasource: targetDs.id,
              session,
            });
            send('trace', { status: 'ok', tool: 'author-calc', text: `Created "${discreteCaption}"` });
            fieldsData = await callDesktopTool('list-available-fields', { session, verbosity: 'full' });
            fields = fieldsData.fields ?? [];
            discreteField = fields.find(f => f.datasource === targetDs.id && fieldCaptionOf(f) === discreteCaption);
          }
          if (!discreteField) {
            send('error', { message: `Could not resolve a discrete version of the "${plan.dimensionCaption}" field for this worksheet.` });
            send('done', {});
            res.end();
            return;
          }
          dimField = discreteField;
        }

        let measureField;
        if (plan.rawFieldCaption) {
          // Plain SUM, no filters — the raw field's own column_ref already matches
          // (default aggregation), no calc needed.
          measureField = fields.find(f => f.datasource === targetDs.id && fieldCaptionOf(f) === plan.rawFieldCaption);
          if (!measureField) {
            send('error', { message: `Could not resolve the "${plan.rawFieldCaption}" field for this worksheet.` });
            send('done', {});
            res.end();
            return;
          }
        } else {
          measureField = fields.find(f => f.datasource === targetDs.id && fieldCaptionOf(f) === plan.calcCaption);
          if (!measureField) {
            send('trace', { status: 'calling', tool: 'author-calc', text: `Creating "${plan.calcCaption}"…` });
            await callDesktopTool('author-calc', {
              caption: plan.calcCaption,
              formula: plan.formula,
              datatype: 'real',
              role: 'measure',
              datasource: targetDs.id,
              session,
            });
            send('trace', { status: 'ok', tool: 'author-calc', text: `Created "${plan.calcCaption}"` });

            fieldsData = await callDesktopTool('list-available-fields', { session, verbosity: 'full' });
            fields = fieldsData.fields ?? [];
            measureField = fields.find(f => f.datasource === targetDs.id && fieldCaptionOf(f) === plan.calcCaption);
          } else {
            send('trace', { status: 'ok', tool: 'list-available-fields', text: `Reusing existing "${plan.calcCaption}"` });
          }
          if (!measureField) {
            send('error', { message: `Could not resolve the "${plan.calcCaption}" calculated field.` });
            send('done', {});
            res.end();
            return;
          }
        }

        const worksheetTitle = `${plan.title} — ${new Date().toISOString().slice(0, 19).replace('T', ' ')}`;
        send('trace', { status: 'calling', tool: 'apply-worksheet', text: `Building "${plan.title}"…` });
        await callDesktopTool('apply-worksheet', {
          session,
          templatePlan: {
            templateName: 'ranking-ordered-bar',
            title: worksheetTitle,
            datasource: targetDs.id,
            fieldMapping: { field_base_1: dimField.column_ref, field_base_2: measureField.column_ref },
          },
        });
        send('trace', { status: 'ok', tool: 'apply-worksheet', text: `Built "${worksheetTitle}"` });

        await fs.promises.mkdir(TABLEAU_DESKTOP_OUTPUT_DIR, { recursive: true });
        const slug = plan.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40);
        const savedPath = path.join(TABLEAU_DESKTOP_OUTPUT_DIR, `${slug}-${Date.now()}.twbx`);
        send('trace', { status: 'calling', tool: 'save-workbook', text: 'Saving workbook…' });
        await callDesktopTool('save-workbook', { filePath: savedPath, session });
        send('trace', { status: 'ok', tool: 'save-workbook', text: `Saved to ${savedPath}` });

        send('done', { savedPath, worksheetTitle });
      } catch (err) {
        send('error', { message: err.message });
        send('done', {});
      }
      res.end();
    });
    return;
  }

  res.writeHead(404); res.end();
});

server.listen(PORT, () => console.log(`Server running → http://localhost:${PORT}`));
