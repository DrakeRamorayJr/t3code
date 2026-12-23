// Scripted Claude API: a prompt keyword picks the tool calls, everything else gets a plain answer.
import http from 'node:http'; import fs from 'node:fs';
const log = (o) => fs.appendFileSync(new URL('api.log', import.meta.url), JSON.stringify(o) + '\n');
const textOf = (c) => typeof c === 'string' ? c : (c ?? []).map(b => b.type === 'text' ? b.text : '').join('\n');
const M = 'claude-opus-4-8';
const task = (title, providerInstanceId) => ['delegate_task', {task: 'Report ready.', title, target: {providerInstanceId, model: M}}];
const SCRIPT = [
  [/Split the report work/, [task('service_pbix', 'claudeAgent'), task('dataviz_mcp', 'claude_lab'), task('dataviz_tools', 'claude_lab')]],
  [/Look at the charts yourself/, [['Agent', {description: 'Check charts', prompt: 'Report ready.', subagent_type: 'general-purpose'}]]],
];
http.createServer((req, res) => {
  let raw = ''; req.on('data', c => raw += c); req.on('end', () => {
    if (!req.url.startsWith('/v1/messages') || req.url.includes('count_tokens')) { res.setHeader('content-type', 'application/json'); return res.end(JSON.stringify(req.url.includes('count_tokens') ? {input_tokens: 10} : {data: []})); }
    const body = JSON.parse(raw || '{}'); const msgs = body.messages ?? []; const last = msgs.at(-1);
    const isResult = Array.isArray(last?.content) && last.content.some(b => b.type === 'tool_result');
    const recent = msgs.slice(msgs.findLastIndex(m => m.role === 'assistant') + 1).map(m => textOf(m.content)).join('\n');
    const wanted = isResult ? [] : SCRIPT.find(([re]) => re.test(recent))?.[1] ?? [];
    const calls = wanted.flatMap(([n, input]) => { const t = (body.tools ?? []).find(t => t.name === n || t.name.endsWith('__' + n)); return t ? [[t.name, input]] : []; });
    log({calls: calls.length, wanted: wanted.length, tools: (body.tools ?? []).length});
    const blocks = calls.length ? calls.map(([name, input]) => ({type: 'tool_use', id: 'toolu_' + Math.random().toString(36).slice(2), name, input})) : [{type: 'text', text: isResult ? 'The work is split across both accounts.' : 'Ready.'}];
    const stop = calls.length ? 'tool_use' : 'end_turn';
    const usage = {input_tokens: 10, output_tokens: 5, cache_creation_input_tokens: 0, cache_read_input_tokens: 0};
    const message = {id: 'msg_' + Date.now(), type: 'message', role: 'assistant', model: body.model, content: [], stop_reason: null, stop_sequence: null, usage};
    if (!body.stream) { res.setHeader('content-type', 'application/json'); return res.end(JSON.stringify({...message, content: blocks, stop_reason: stop})); }
    res.setHeader('content-type', 'text/event-stream');
    const send = (type, o) => res.write(`event: ${type}\ndata: ${JSON.stringify({type, ...o})}\n\n`);
    send('message_start', {message});
    blocks.forEach((b, index) => {
      send('content_block_start', {index, content_block: b.type === 'text' ? {type: 'text', text: ''} : {...b, input: {}}});
      send('content_block_delta', {index, delta: b.type === 'text' ? {type: 'text_delta', text: b.text} : {type: 'input_json_delta', partial_json: JSON.stringify(b.input)}});
      send('content_block_stop', {index});
    });
    send('message_delta', {delta: {stop_reason: stop, stop_sequence: null}, usage}); send('message_stop', {}); res.end();
  });
}).listen(8899, '127.0.0.1');
