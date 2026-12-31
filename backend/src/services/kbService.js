import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DEFAULT_KB_DIR = path.resolve(__dirname, '../../knowledge-base');

const STOPWORDS = new Set([
  'a', 'an', 'and', 'are', 'as', 'at', 'be', 'been', 'being', 'between', 'by',
  'can', 'could', 'describe', 'did', 'do', 'does', 'explain', 'for', 'from',
  'had', 'has', 'have', 'here', 'how', 'i', 'if', 'in', 'into', 'is', 'it',
  'its', 'me', 'mean', 'means', 'my', 'of', 'on', 'or', 'our', 'please',
  'should', 'tell', 'that', 'the', 'their', 'them', 'then', 'there', 'these',
  'they', 'this', 'those', 'to', 'us', 'was', 'we', 'were', 'what', 'when',
  'where', 'which', 'who', 'why', 'will', 'with', 'would', 'you', 'your',
]);

function normalizeToken(raw) {
  let token = raw.toLowerCase().replace(/[^a-z0-9]/g, '');
  if (token.length <= 2) return token;
  if (token.endsWith('ies') && token.length > 4) {
    token = `${token.slice(0, -3)}y`;
  } else if (token.endsWith('ing') && token.length > 5) {
    token = token.slice(0, -3);
  } else if (token.endsWith('ed') && token.length > 4) {
    token = token.slice(0, -2);
  } else if (token.endsWith('s') && !token.endsWith('ss') && token.length > 3) {
    token = token.slice(0, -1);
  }
  return token;
}

export function tokenize(text) {
  if (!text || typeof text !== 'string') return [];
  return text
    .toLowerCase()
    .split(/[^a-z0-9_]+/)
    .map((w) => w.trim())
    .filter(Boolean)
    .filter((w) => !STOPWORDS.has(w))
    .map(normalizeToken)
    .filter((w) => w.length > 1);
}

function buildSnippet(content, queryTokens, maxLength = 220) {
  const lines = content
    .split('\n')
    .map((line) => line.replace(/^#+\s*/, '').replace(/^[-*]\s*/, '').trim())
    .filter((line) => line.length > 18);

  if (lines.length === 0) {
    return content.slice(0, maxLength).trim();
  }

  const querySet = new Set(queryTokens);
  let bestLine = lines[0];
  let bestHits = -1;

  for (const line of lines) {
    const lineTokens = tokenize(line);
    const hits = lineTokens.reduce((acc, tok) => acc + (querySet.has(tok) ? 1 : 0), 0);
    if (hits > bestHits) {
      bestHits = hits;
      bestLine = line;
    }
  }

  if (bestLine.length <= maxLength) {
    return bestLine;
  }
  return `${bestLine.slice(0, maxLength - 3).trim()}...`;
}

/**
 * Loads Markdown KB files and chunks them by `## ` subsections while retaining
 * the parent document metadata so both concise sections and full docs stay aligned.
 */
function loadKnowledgeBaseChunks(kbDir = DEFAULT_KB_DIR) {
  if (!fs.existsSync(kbDir)) {
    return { docs: [], chunks: [] };
  }
  const files = fs
    .readdirSync(kbDir)
    .filter((file) => file.endsWith('.md'))
    .sort();

  const docs = [];
  const chunks = [];

  for (const file of files) {
    const fullPath = path.join(kbDir, file);
    const raw = fs.readFileSync(fullPath, 'utf-8').trim();
    const lines = raw.split('\n');
    const headingLine = lines.find((line) => line.startsWith('# '));
    const docTitle = headingLine ? headingLine.replace(/^#\s+/, '').trim() : file.replace(/\.md$/, '');
    const docId = file.replace(/\.md$/, '');

    docs.push({ id: docId, title: docTitle, content: raw });

    // Split body into sections by ## headers
    const bodyLines = lines.filter((line) => line !== headingLine);
    let currentHeading = docTitle;
    let currentLines = [];
    const sections = [];

    for (const line of bodyLines) {
      if (line.startsWith('## ')) {
        if (currentLines.join('\n').trim()) {
          sections.push({ heading: currentHeading, text: currentLines.join('\n').trim() });
        }
        currentHeading = line.replace(/^##\s+/, '').trim();
        currentLines = [];
      } else {
        currentLines.push(line);
      }
    }
    if (currentLines.join('\n').trim()) {
      sections.push({ heading: currentHeading, text: currentLines.join('\n').trim() });
    }

    if (sections.length === 0) {
      chunks.push({
        chunkId: docId,
        docId,
        title: docTitle,
        sectionTitle: docTitle,
        body: raw,
        fullDocContent: raw,
      });
    } else {
      sections.forEach((sec, idx) => {
        chunks.push({
          chunkId: `${docId}#s${idx + 1}`,
          docId,
          title: docTitle,
          sectionTitle: `${docTitle} — ${sec.heading}`,
          body: sec.text,
          fullDocContent: raw,
        });
      });
    }
  }

  return { docs, chunks };
}

function buildIndex({ docs, chunks }) {
  const chunkCount = chunks.length;
  const df = new Map();

  const tokenizedChunks = chunks.map((chunk) => {
    const titleTokens = tokenize(chunk.sectionTitle);
    const bodyTokens = tokenize(chunk.body);

    const tfMap = new Map();
    for (const token of titleTokens) {
      tfMap.set(token, (tfMap.get(token) || 0) + 2.0);
    }
    for (const token of bodyTokens) {
      tfMap.set(token, (tfMap.get(token) || 0) + 1.0);
    }

    for (const term of tfMap.keys()) {
      df.set(term, (df.get(term) || 0) + 1);
    }

    return { chunk, tfMap };
  });

  const idf = (term) => {
    const freq = df.get(term) || 0;
    return Math.log((chunkCount + 1) / (freq + 1)) + 1;
  };

  const indexedChunks = tokenizedChunks.map(({ chunk, tfMap }) => {
    const vector = new Map();
    let normSq = 0;

    for (const [term, rawTf] of tfMap.entries()) {
      const weight = (1 + Math.log(rawTf)) * idf(term);
      vector.set(term, weight);
      normSq += weight * weight;
    }

    const norm = Math.sqrt(normSq) || 1;
    for (const [term, weight] of vector.entries()) {
      vector.set(term, weight / norm);
    }

    return { ...chunk, vector };
  });

  return { docs, chunkCount, idf, indexedChunks };
}

let cachedIndex = buildIndex(loadKnowledgeBaseChunks());

export function reloadKnowledgeBase(kbDir = DEFAULT_KB_DIR) {
  cachedIndex = buildIndex(loadKnowledgeBaseChunks(kbDir));
  return cachedIndex.docs.length;
}

export function getKnowledgeBaseDocs() {
  return cachedIndex.docs.map((doc) => ({ ...doc }));
}

/**
 * Scores all KB documents against a query using section-level TF-IDF cosine
 * similarity (taking each document's best-matching section). Out-of-vocabulary
 * query terms stay in the query norm so unrelated topics receive low scores.
 */
export function scoreAllDocuments(query) {
  const queryTokens = tokenize(query);
  if (queryTokens.length === 0) {
    return cachedIndex.docs.map((doc) => ({
      id: doc.id,
      title: doc.title,
      score: 0,
      snippet: buildSnippet(doc.content, []),
      content: doc.content,
    }));
  }

  const queryTf = new Map();
  for (const token of queryTokens) {
    queryTf.set(token, (queryTf.get(token) || 0) + 1);
  }

  const queryVec = new Map();
  let queryNormSq = 0;
  for (const [term, rawTf] of queryTf.entries()) {
    const weight = (1 + Math.log(rawTf)) * cachedIndex.idf(term);
    queryVec.set(term, weight);
    queryNormSq += weight * weight;
  }

  const queryNorm = Math.sqrt(queryNormSq) || 1;
  for (const [term, weight] of queryVec.entries()) {
    queryVec.set(term, weight / queryNorm);
  }

  const bestByDoc = new Map();

  for (const chunk of cachedIndex.indexedChunks) {
    let dot = 0;
    for (const [term, qWeight] of queryVec.entries()) {
      const dWeight = chunk.vector.get(term);
      if (dWeight) {
        dot += qWeight * dWeight;
      }
    }
    const score = Number(dot.toFixed(4));
    const currentBest = bestByDoc.get(chunk.docId);
    if (!currentBest || score > currentBest.score) {
      bestByDoc.set(chunk.docId, {
        id: chunk.docId,
        title: chunk.title,
        score,
        snippet: buildSnippet(chunk.body, queryTokens),
        content: chunk.fullDocContent,
      });
    }
  }

  return Array.from(bestByDoc.values()).sort((a, b) => b.score - a.score);
}

/**
 * Retrieves relevant KB documents above the configured relevance threshold and
 * prunes weak trailing matches via relative-margin filtering.
 */
export function retrieveRelevantDocs(query, options = {}) {
  const threshold = options.threshold ?? 0.25;
  const topK = options.topK ?? 3;
  const relativeMargin = options.relativeMargin ?? 0.55;

  const allCandidates = scoreAllDocuments(query);
  const topCandidates = allCandidates.slice(0, topK);
  const topScore = topCandidates[0]?.score ?? 0;

  const aboveThreshold = topCandidates.filter((doc) => doc.score >= threshold);
  const accepted =
    aboveThreshold.length === 0
      ? []
      : aboveThreshold.filter(
          (doc, idx) => idx === 0 || doc.score >= Math.max(threshold, topScore * relativeMargin)
        );

  return {
    accepted,
    topCandidates,
    topScore,
    threshold,
  };
}
