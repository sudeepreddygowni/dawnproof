import { createProviderFromModel, type ModelProvider } from '@future-agi/omega-core';
import { agent } from '@future-agi/omega-sdk';

export const modelId = 'groq:openai/gpt-oss-20b';

// One provider per operation. Bound HTTP attempts as well as Omega turns: a
// vendor-format fallback or internal retry must not silently spend another call.
export function groq(cap: 256 | 1024, apiKey = process.env.GROQ_API_KEY, send = fetch): ModelProvider {
  if (!apiKey) throw new Error('Groq credential unavailable');
  let sent = false;
  const native = createProviderFromModel(modelId, {
    apiKey, retry: false, nativeStructuredOutput: true, timeoutMs: 15_000, totalTimeoutMs: 20_000,
    fetch: async (url, init) => {
      if (sent || String(url) !== 'https://api.groq.com/openai/v1/chat/completions' ||
          init?.method !== 'POST' || typeof init.body !== 'string' || Buffer.byteLength(init.body) > 16_384) {
        throw new Error('Provider request refused');
      }
      const request = JSON.parse(init.body);
      if (request.max_tokens !== cap || request.model !== modelId.slice(5) || request.tools?.length) {
        throw new Error('Unexpected provider settings');
      }
      sent = true;
      return send(url, { ...init, redirect: 'error' });
    },
  });
  return {
    id: native.id, supports: ['text'],
    generate: request => native.generate({ ...request, tools: [], reasoningEffort: 'low', maxOutputTokens: cap }),
  };
}

if (import.meta.main) {
  try {
    const model = groq(256);
    const probe = agent({ id: 'probe', name: 'Probe', instructions: 'Return JSON.', model: model.id, tools: [] });
    const reply = await model.generate({
      agent: probe.spec, tools: [], modalities: ['text'],
      messages: [{ role: 'user', content: 'Return exactly {"ok":true} as JSON.' }],
      responseFormat: { type: 'json_schema', name: 'probe', schema: {
        type: 'object', properties: { ok: { type: 'boolean' } }, required: ['ok'], additionalProperties: false,
      } },
    });
    if (typeof reply.content !== 'string' || JSON.parse(reply.content).ok !== true) throw new Error();
    console.log(JSON.stringify({ at: new Date().toISOString(), modelId, probe: 'passed', cap: 256 }));
  } catch {
    console.error('Groq probe failed');
    process.exitCode = 1;
  }
}
