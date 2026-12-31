const fs = require('fs');
const path = require('path');

const DOCS_DIR = path.join(__dirname, '..', 'mock-data', 'company-docs');

const STOP_WORDS = new Set([
  'the', 'is', 'in', 'at', 'of', 'on', 'and', 'a', 'an', 'to', 'for', 'with',
  'by', 'from', 'or', 'be', 'are', 'was', 'were', 'it', 'that', 'this', 'as',
  'if', 'can', 'do', 'we', 'i', 'our', 'you', 'your', 'my', 'what', 'how',
  'when', 'where', 'which', 'who', 'should', 'not', 'only', 'any', 'into',
  'about', 'me', 'us', 'have', 'has', 'had', 'will', 'would', 'hai', 'kya',
  'kaise', 'mein', 'ko', 'se', 'ki', 'ka', 'ke'
]);

function tokenize(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 1 && !STOP_WORDS.has(w));
}

class LocalRAG {
  constructor() {
    this.chunks = [];
    this.docCount = 0;
    this.idf = new Map();
    this.loadDocs();
  }

  loadDocs() {
    this.chunks = [];
    if (!fs.existsSync(DOCS_DIR)) return;
    const files = fs.readdirSync(DOCS_DIR).filter((f) => f.endsWith('.md') || f.endsWith('.txt'));
    this.docCount = files.length;

    for (const file of files) {
      const fullPath = path.join(DOCS_DIR, file);
      const raw = fs.readFileSync(fullPath, 'utf8');
      const titleMatch = raw.match(/^#\s+(.+)$/m);
      const docTitle = titleMatch ? titleMatch[1].replace(/\s*\(SYNTHETIC\)/i, '').trim() : file;

      // Split on markdown ## sections for crisp, contextual chunks
      const sections = raw.split(/\n(?=##\s+)/);
      sections.forEach((sec, idx) => {
        const clean = sec.trim();
        if (!clean || clean.length < 30) return;
        const secTitleMatch = clean.match(/^#{1,2}\s+(.+)$/m);
        const tokens = tokenize(clean);
        const tf = new Map();
        for (const t of tokens) tf.set(t, (tf.get(t) || 0) + 1);
        this.chunks.push({
          id: `${file}#${idx}`,
          file,
          docTitle,
          section: secTitleMatch ? secTitleMatch[1].trim() : 'Overview',
          text: clean,
          tokens,
          tf
        });
      });
    }

    // Compute smoothed IDF across chunks
    const df = new Map();
    for (const chunk of this.chunks) {
      const seen = new Set(chunk.tokens);
      for (const t of seen) df.set(t, (df.get(t) || 0) + 1);
    }
    const N = Math.max(this.chunks.length, 1);
    this.idf = new Map();
    for (const [term, count] of df.entries()) {
      this.idf.set(term, Math.log((N + 1) / (count + 0.5)) + 1);
    }
  }

  retrieve(query, topK = 4) {
    if (this.chunks.length === 0) return [];
    const qTokens = tokenize(query);
    if (qTokens.length === 0) return this.chunks.slice(0, topK);

    const scored = this.chunks.map((chunk) => {
      let score = 0;
      const lowerText = chunk.text.toLowerCase();
      for (const term of qTokens) {
        const freq = chunk.tf.get(term) || 0;
        if (freq > 0) {
          const idf = this.idf.get(term) || 1;
          score += idf * (1 + Math.log(freq));
        }
        // Small boost for exact section/title match
        if (chunk.section.toLowerCase().includes(term) || chunk.docTitle.toLowerCase().includes(term)) {
          score += 1.8;
        }
      }
      if (lowerText.includes(query.toLowerCase().trim()) && query.trim().length > 4) {
        score += 3;
      }
      return { ...chunk, score };
    });

    return scored
      .filter((c) => c.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, topK);
  }

  listDocs() {
    const seen = new Map();
    for (const c of this.chunks) {
      if (!seen.has(c.file)) {
        seen.set(c.file, { file: c.file, title: c.docTitle, sections: 0 });
      }
      seen.get(c.file).sections += 1;
    }
    return Array.from(seen.values());
  }
}

module.exports = { LocalRAG };
