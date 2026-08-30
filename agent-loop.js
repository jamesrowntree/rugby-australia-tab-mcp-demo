import AnthropicBedrock from '@anthropic-ai/bedrock-sdk';
import { SYSTEM_PROMPT } from './system-prompt.js';

const MODEL  = process.env.CLAUDE_MODEL || 'claude-sonnet-4-6';
const TOKEN  = process.env.ANTHROPIC_AUTH_TOKEN;
const BASE   = process.env.ANTHROPIC_BEDROCK_BASE_URL;

// The gateway proxies Bedrock but authenticates via Bearer token.
// We use @anthropic-ai/bedrock-sdk for the Bedrock request/response format,
// then swap the sigv4 Authorization header with Bearer in a custom fetch.
const anthropic = new AnthropicBedrock({
  baseURL:      BASE,
  awsRegion:    'us-east-2',
  awsAccessKey: 'placeholder',
  awsSecretKey: 'placeholder',
  fetch: (url, init) => {
    const headers = new Headers(init?.headers ?? {});
    headers.set('Authorization', `Bearer ${TOKEN}`);
    // Remove sigv4 signing artifacts that would confuse the proxy
    headers.delete('x-amz-date');
    headers.delete('x-amz-security-token');
    return globalThis.fetch(url, { ...init, headers });
  }
});

export { anthropic };

const VISION_MIME_TYPES = new Set(['image/png', 'image/jpeg', 'image/gif', 'image/webp']);

function sse(res, event, data) {
  res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
}

export async function runAgentLoop({ messages, res, mcpClient, tools, signal, systemPromptOverride }) {
  const MAX_ITER   = 8;
  const startTime  = Date.now();
  const msgHistory = [...messages];
  let   dataContexts = 0;
  let   iter = 0;
  let   lastListFilter = null;
  let   queryContext   = null;
  const queryContexts  = [];

  // system + tools are identical on every iteration of this loop and across
  // every request the app serves — mark both as cache breakpoints so repeat
  // calls read from cache instead of reprocessing ~29k tokens from scratch.
  const systemBlock = [{
    type: 'text',
    text: systemPromptOverride ?? SYSTEM_PROMPT,
    cache_control: { type: 'ephemeral' },
  }];
  const cachedTools = tools.length
    ? [...tools.slice(0, -1), { ...tools[tools.length - 1], cache_control: { type: 'ephemeral' } }]
    : tools;

  while (iter++ < MAX_ITER) {
    if (signal?.aborted) return;
    const stream = await anthropic.messages.stream({
      model:       MODEL,
      max_tokens:  4096,
      temperature: 0,       // deterministic query generation — prevents VQL variance across runs
      system:      systemBlock,
      tools:       cachedTools,
      messages:    msgHistory
    }, { signal });

    const toolCalls = [];

    for await (const event of stream) {
      if (event.type === 'content_block_delta') {
        if (event.delta.type === 'text_delta') {
          sse(res, 'chunk', { text: event.delta.text });
        }
      }
      if (event.type === 'content_block_start' &&
          event.content_block.type === 'tool_use') {
        toolCalls.push({ id: event.content_block.id,
                         name: event.content_block.name, input: {} });
        sse(res, 'trace', { status: 'calling', tool: event.content_block.name,
                            text: `Calling ${event.content_block.name}…` });
      }
      if (event.type === 'content_block_delta' &&
          event.delta.type === 'input_json_delta') {
        const tc = toolCalls[toolCalls.length - 1];
        if (tc) tc._raw = (tc._raw || '') + event.delta.partial_json;
      }
      if (event.type === 'content_block_stop' && toolCalls.length) {
        const tc = toolCalls[toolCalls.length - 1];
        if (tc && tc._raw) {
          try { tc.input = JSON.parse(tc._raw); } catch {}
        }
      }
    }

    const finalMsg = await stream.finalMessage();
    msgHistory.push({ role: 'assistant', content: finalMsg.content });

    if (finalMsg.stop_reason === 'end_turn') {
      const elapsed = Math.round((Date.now() - startTime) / 1000);
      sse(res, 'meta', { elapsed, dataContexts, queryContext, queryContexts });
      sse(res, 'done', {});
      return;
    }

    // Execute tool calls
    if (signal?.aborted) return;
    const toolResults = [];
    for (const tc of toolCalls.filter(t => t.name)) {
      if (signal?.aborted) break;
      try {
        const result = await mcpClient.callTool({ name: tc.name, arguments: tc.input }, undefined, { signal });
        const imgContent = result.content?.find(c => c.type === 'image');
        if (imgContent) {
          sse(res, 'image', { src: `data:${imgContent.mimeType};base64,${imgContent.data}` });
        }
        if (['query-datasource', 'get-view-data', 'get-view-image'].includes(tc.name)) {
          dataContexts += 1;
        }
        if (tc.name === 'list-datasources' && tc.input?.filter) {
          lastListFilter = tc.input.filter;
        }
        if (['query-datasource', 'get-view-data'].includes(tc.name)) {
          queryContext = { tool: tc.name, listFilter: lastListFilter, query: tc.input };
          queryContexts.push(queryContext);
        }
        sse(res, 'trace', { status: result.isError ? 'error' : 'ok', tool: tc.name,
                            text: result.isError
                              ? `${tc.name} → error: ${result.content?.[0]?.text ?? 'unknown error'}`
                              : `${tc.name} → ${result.content?.length ?? 0} result(s)` });
        toolResults.push({
          type: 'tool_result',
          tool_use_id: tc.id,
          content: result.content?.map(c => {
            if (c.type === 'image' && c.data && c.mimeType && VISION_MIME_TYPES.has(c.mimeType)) {
              return {
                type: 'image',
                source: { type: 'base64', media_type: c.mimeType, data: c.data }
              };
            }
            return { type: 'text', text: c.text || JSON.stringify(c) };
          }) || []
        });
      } catch (err) {
        if (signal?.aborted) return;
        sse(res, 'trace', { status: 'error', tool: tc.name, text: err.message });
        toolResults.push({ type: 'tool_result', tool_use_id: tc.id, is_error: true,
                           content: [{ type: 'text', text: err.message }] });
      }
    }
    msgHistory.push({ role: 'user', content: toolResults });
  }

  sse(res, 'error', { message: 'Max iterations reached without a final answer.' });
  sse(res, 'done', {});
}
