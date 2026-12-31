import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const backendRoot = path.resolve(__dirname, '../..');
const repoRoot = path.resolve(backendRoot, '..');

// Load root .env first, then backend/.env if present (without overriding real shell env vars)
for (const envPath of [path.join(repoRoot, '.env'), path.join(backendRoot, '.env')]) {
  if (fs.existsSync(envPath)) {
    dotenv.config({ path: envPath });
  }
}

function parseNumber(value, fallback) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

export function getConfig() {
  return {
    port: parseNumber(process.env.PORT, 4000),
    corsOrigin: process.env.CORS_ORIGIN || 'http://localhost:5173,http://localhost:5174',
    llmProvider: (process.env.LLM_PROVIDER || 'auto').toLowerCase(),
    geminiApiKey: process.env.GEMINI_API_KEY || '',
    geminiModel: process.env.GEMINI_MODEL || 'gemini-2.5-flash',
    openaiApiKey: process.env.OPENAI_API_KEY || '',
    openaiBaseUrl: (process.env.OPENAI_BASE_URL || 'https://api.openai.com/v1').replace(/\/$/, ''),
    openaiModel: process.env.OPENAI_MODEL || 'gpt-4o-mini',
    ollamaBaseUrl: (process.env.OLLAMA_BASE_URL || 'http://localhost:11434').replace(/\/$/, ''),
    ollamaModel: process.env.OLLAMA_MODEL || 'llama3.2',
    llmTimeoutMs: parseNumber(process.env.LLM_TIMEOUT_MS, 8000),
    llmMaxRetries: Math.max(0, Math.min(3, parseNumber(process.env.LLM_MAX_RETRIES, 2))),
    relevanceThreshold: parseNumber(process.env.RELEVANCE_THRESHOLD, 0.25),
    forceToolFailure: String(process.env.FORCE_TOOL_FAILURE || 'false').toLowerCase() === 'true',
    simulateLlmTimeout: String(process.env.SIMULATE_LLM_TIMEOUT || 'false').toLowerCase() === 'true',
  };
}
