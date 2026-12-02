import { redactSecrets } from './privacy.mjs';
function endpoint(base, suffix) {
  const url = new URL(base);
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) throw new Error('Provider URL must be an HTTP(S) endpoint without embedded credentials');
  return `${url.toString().replace(/\/$/, '')}${suffix}`;
}
async function post(url, body, key, timeoutMs, fetcher) {
  const response = await fetcher(url, {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(timeoutMs),
    headers: { 'Content-Type': 'application/json', ...(key ? { Authorization: `Bearer ${key}` } : {}) },
    body: JSON.stringify(body),
  });
  if (!response.ok) throw new Error(`Provider returned HTTP ${response.status}`);
  const text = await response.text();
  if (text.length > 2_000_000) throw new Error('Provider response exceeds limit');
  try { return JSON.parse(text); } catch { throw new Error('Provider returned invalid JSON'); }
}
export function createEnvironmentAdapters(env = process.env, { fetcher = globalThis.fetch } = {}) {
  const llmMode = env.VEIL_LLM_PROVIDER || 'openai', embedMode = env.VEIL_EMBEDDINGS_PROVIDER || 'openai';
  const llmBase = env.VEIL_LLM_BASE_URL, embedBase = env.VEIL_EMBEDDINGS_BASE_URL;
  const llmModel = env.VEIL_LLM_MODEL, embedModel = env.VEIL_EMBEDDINGS_MODEL;
  const timeoutMs = Math.max(500, Math.min(30_000, Number(env.VEIL_PROVIDER_TIMEOUT_MS) || 8_000));
  let llm, embedding;
  if (llmBase && llmModel) {
    const url = endpoint(llmBase, llmMode === 'ollama' ? '/api/chat' : '/chat/completions');
    llm = { name: `${llmMode}:${llmModel}`, async generate({ system, user }) {
      const messages = [{ role: 'system', content: system }, { role: 'user', content: user }];
      const data = await post(url, { model: llmModel, messages, ...(llmMode === 'ollama' ? { stream: false, options: { num_predict: 180, temperature: .7 } } : { max_tokens: 180, temperature: .7 }) }, env.VEIL_LLM_API_KEY, timeoutMs, fetcher);
      const result = llmMode === 'ollama' ? data.message?.content : data.choices?.[0]?.message?.content;
      if (typeof result !== 'string' || !result.trim()) throw new Error('Provider returned an empty reply');
      return result;
    } };
  }
  if (embedBase && embedModel) {
    const dimensions = Number(env.VEIL_EMBEDDINGS_DIMENSIONS) || 0;
    if (!Number.isInteger(dimensions) || dimensions < 0 || dimensions > 16384) throw new Error('Invalid embedding dimensions');
    const url = endpoint(embedBase, embedMode === 'ollama' ? '/api/embed' : '/embeddings');
    embedding = { name: `${embedMode}:${embedModel}`, dimensions, async embed(texts) {
      const data = await post(url, { model: embedModel, input: texts.map(redactSecrets) }, env.VEIL_EMBEDDINGS_API_KEY, timeoutMs, fetcher);
      const result = embedMode === 'ollama' ? data.embeddings : Array.isArray(data.data) ? [...data.data].sort((a, b) => a.index - b.index).map(v => v.embedding) : undefined;
      if (!Array.isArray(result) || result.length !== texts.length) throw new Error('Invalid embedding batch');
      return result;
    } };
  }
  return { llm, embedding };
}
