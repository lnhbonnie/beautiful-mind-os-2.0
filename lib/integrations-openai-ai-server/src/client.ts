import OpenAI from "openai";

/**
 * OpenAI client.
 *
 * Off Replit, set OPENAI_API_KEY (your own key). On Replit, the built-in
 * AI integration variables still work. If neither is set, the client is
 * still created lazily, calls fail, and callers fall back gracefully
 * instead of crashing the whole server at startup.
 */
const apiKey =
  process.env.OPENAI_API_KEY ?? process.env.AI_INTEGRATIONS_OPENAI_API_KEY;
const baseURL = process.env.OPENAI_API_KEY
  ? undefined
  : process.env.AI_INTEGRATIONS_OPENAI_BASE_URL;

export const isOpenAIConfigured = Boolean(apiKey);

let _client: OpenAI | null = null;

function getClient(): OpenAI {
  if (!apiKey) {
    throw new Error("OPENAI_API_KEY is not set");
  }
  if (!_client) _client = new OpenAI({ apiKey, baseURL });
  return _client;
}

// Proxy keeps the existing `openai.chat.completions.create(...)` call sites working.
export const openai = new Proxy({} as OpenAI, {
  get(_target, prop) {
    return Reflect.get(getClient(), prop);
  },
});
