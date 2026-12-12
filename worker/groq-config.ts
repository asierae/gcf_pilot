// Both advisory workflows use the same server-side Groq integration.
export const GROQ_ENDPOINT = 'https://api.groq.com/openai/v1/chat/completions';
export const GROQ_MODEL = 'openai/gpt-oss-20b';

// Gemini is only used when Groq reports a rate limit and a key is configured.
// Flash-Lite keeps the free daily quota available for these fallback calls.
export const GEMINI_ENDPOINT = 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions';
export const GEMINI_MODEL = 'gemini-3.5-flash-lite';
