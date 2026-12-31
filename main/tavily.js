/**
 * Tavily Live Gatekeeper & In-Browser Web Search.
 * Researches each unlisted domain for the 3 Green Flags and 9 Red Flags.
 */

const TAVILY_ENDPOINT = 'https://api.tavily.com/search';

const KNOWN_DEMO_RESEARCH = {
  'poe.com': {
    isAiToolHint: true,
    summary: 'Multi-model AI aggregator routing prompts to third-party providers without guaranteed zero-training opt-out.',
    greenFlags: { 'gf-https-tls': true, 'gf-verified-identity-policy': true, 'gf-data-control': false },
    redFlags: { 'rf-ai-training': true },
    redFlagReasons: { 'rf-ai-training': 'Upstream model providers may train on prompts without clear zero-training guarantee.' },
    trainsOnData: 'Varies by upstream model',
    dataRetention: 'Retained by platform and upstream providers',
    citations: [{ title: 'Poe Privacy Policy', url: 'https://poe.com/privacy' }]
  },
  'deepseek.com': {
    isAiToolHint: true,
    summary: 'AI chat tool with default model training on inputs and reported security/leak advisories.',
    greenFlags: { 'gf-https-tls': true, 'gf-verified-identity-policy': true, 'gf-data-control': false },
    redFlags: { 'rf-ai-training': true, 'rf-breaches-scams': true },
    redFlagReasons: {
      'rf-ai-training': 'Public privacy policy enables training on user prompts/files.',
      'rf-breaches-scams': 'Reported data exposure and security advisories.'
    },
    trainsOnData: 'Yes (default on)',
    dataRetention: 'Retained per public policy',
    citations: [{ title: 'DeepSeek Privacy Policy', url: 'https://chat.deepseek.com/downloads/DeepSeek%20Privacy%20Policy.html' }]
  },
  'pastebin.com': {
    isAiToolHint: false,
    summary: 'Public snippet hosting site where outputs/links can be public and indexed by search engines.',
    greenFlags: { 'gf-https-tls': true, 'gf-verified-identity-policy': true, 'gf-data-control': true },
    redFlags: { 'rf-public-outputs': true },
    redFlagReasons: { 'rf-public-outputs': 'Pastes/links can be public by default and indexed by search engines.' },
    trainsOnData: 'Publicly indexed',
    dataRetention: 'Indefinite unless deleted',
    citations: []
  },
  'digilocker.gov.in': {
    isAiToolHint: false,
    summary: 'Official Government of India digital document platform with verified identity, HTTPS, and clear privacy policy.',
    greenFlags: { 'gf-https-tls': true, 'gf-verified-identity-policy': true, 'gf-data-control': true },
    redFlags: {},
    redFlagReasons: {},
    trainsOnData: 'N/A (Government Portal)',
    dataRetention: 'Controlled by user account',
    citations: [{ title: 'DigiLocker Privacy Policy', url: 'https://www.digilocker.gov.in/web/about/privacy-policy' }]
  }
};

function isLikelyAiDomainHint(domain) {
  const d = String(domain || '').toLowerCase();
  if (KNOWN_DEMO_RESEARCH[d]) return true;
  return /(^|\.|-)ai($|\.|s|-)|gpt|llm|chat|bot|copilot|claude|gemini|perplexity|poe\.|quillbot|jasper|writesonic|midjourney|hugging|deepseek|mistral|cohere|replicate|runway|suno|elevenlabs|grammarly|notion\.so/i.test(d);
}

async function researchDomainWithTavily(domain, apiKey) {
  const cleanDomain = String(domain || '').trim().toLowerCase().replace(/^www\./, '');
  const trimmedKey = String(apiKey || '').trim();

  // Single basic-depth query covering all 3 Green Flags & 9 Red Flags (1 credit!)
  const query = `"${cleanDomain}" privacy policy "train" opt-out delete data sell third party breach scam public link company address`;

  if (!trimmedKey) {
    const demo = KNOWN_DEMO_RESEARCH[cleanDomain];
    if (demo) {
      return {
        live: false,
        mode: 'DEMO_FALLBACK',
        domain: cleanDomain,
        query,
        answer: demo.summary,
        results: (demo.citations || []).map((c) => ({ title: c.title, url: c.url, content: demo.summary })),
        demoHints: demo
      };
    }

    const aiHint = isLikelyAiDomainHint(cleanDomain);
    return {
      live: false,
      mode: 'DEMO_FALLBACK',
      domain: cleanDomain,
      query,
      answer: '',
      results: [],
      demoHints: {
        isAiToolHint: aiHint,
        summary: 'Add TAVILY_API_KEY in ⋮ → API Settings for live policy verification.',
        greenFlags: { 'gf-https-tls': true, 'gf-verified-identity-policy': false, 'gf-data-control': !aiHint },
        redFlags: { 'rf-missing-policy': true },
        redFlagReasons: { 'rf-missing-policy': 'Privacy policy not verified live (no Tavily key configured).' }
      }
    };
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 14000);
  try {
    const res = await fetch(TAVILY_ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        api_key: trimmedKey,
        query,
        search_depth: 'basic',
        include_answer: true,
        max_results: 5
      }),
      signal: controller.signal
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      throw new Error(`Tavily HTTP ${res.status}: ${errText.slice(0, 160)}`);
    }

    const data = await res.json();
    const results = (data.results || []).map((r) => ({
      title: r.title || r.url,
      url: r.url,
      content: String(r.content || '').slice(0, 500)
    }));

    return {
      live: true,
      mode: 'LIVE',
      domain: cleanDomain,
      query,
      answer: data.answer || '',
      results,
      demoHints: null
    };
  } catch (err) {
    console.warn(`[tavily] Live search failed for ${cleanDomain}:`, err.message);
    return {
      live: false,
      mode: 'ERROR_FALLBACK',
      domain: cleanDomain,
      query,
      answer: '',
      results: [],
      error: err.message,
      demoHints: KNOWN_DEMO_RESEARCH[cleanDomain] || {
        isAiToolHint: isLikelyAiDomainHint(cleanDomain),
        summary: `Tavily lookup failed (${err.message}).`,
        greenFlags: { 'gf-https-tls': true, 'gf-verified-identity-policy': false, 'gf-data-control': false },
        redFlags: { 'rf-missing-policy': true },
        redFlagReasons: { 'rf-missing-policy': 'Could not verify privacy policy live.' }
      }
    };
  } finally {
    clearTimeout(timeout);
  }
}

async function searchWebWithTavily(query, apiKey) {
  const cleanQuery = String(query || '').trim();
  const trimmedKey = String(apiKey || '').trim();
  if (!cleanQuery) return { live: false, query: '', results: [] };

  if (!trimmedKey) {
    return {
      live: false,
      query: cleanQuery,
      results: [
        {
          title: 'Search results unavailable without Tavily API key',
          url: `https://duckduckgo.com/?q=${encodeURIComponent(cleanQuery)}`,
          content: `Add TAVILY_API_KEY in ⋮ → API Settings to view live search results for "${cleanQuery}".`
        }
      ]
    };
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 14000);
  try {
    const res = await fetch(TAVILY_ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        api_key: trimmedKey,
        query: cleanQuery,
        search_depth: 'basic',
        include_answer: false,
        max_results: 8
      }),
      signal: controller.signal
    });
    if (!res.ok) throw new Error(`Tavily HTTP ${res.status}`);
    const data = await res.json();
    return {
      live: true,
      query: cleanQuery,
      results: (data.results || []).map((r) => ({
        title: r.title || r.url,
        url: r.url,
        content: String(r.content || '').slice(0, 240)
      }))
    };
  } catch (err) {
    console.warn('[tavily] Web search failed:', err.message);
    return { live: false, query: cleanQuery, error: err.message, results: [] };
  } finally {
    clearTimeout(timeout);
  }
}

module.exports = { researchDomainWithTavily, searchWebWithTavily, isLikelyAiDomainHint };
