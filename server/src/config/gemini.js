import { GoogleGenAI } from '@google/genai';

export const GEMINI_MODEL =
  process.env.GEMINI_MODEL?.trim() || 'gemini-3.5-flash-lite';

let cachedClient = null;
let cachedKey = null;

export function isGeminiConfigured() {
  return Boolean(process.env.GEMINI_API_KEY?.trim());
}

/**
 * Returns a server-side GoogleGenAI client using GEMINI_API_KEY.
 * Set GEMINI_USE_VERTEXAI=true only if explicitly using Vertex AI endpoints.
 */
export function getGeminiClient() {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    return null;
  }

  if (cachedClient && cachedKey === apiKey) {
    return cachedClient;
  }

  const useVertex = process.env.GEMINI_USE_VERTEXAI === 'true';

  cachedClient = useVertex
    ? new GoogleGenAI({ vertexai: true, apiKey })
    : new GoogleGenAI({ apiKey });
  cachedKey = apiKey;

  return cachedClient;
}
