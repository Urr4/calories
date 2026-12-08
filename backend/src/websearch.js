const { default: fetch } = require('node-fetch');

const DDG_URL = process.env.WEBSEARCH_URL || 'https://html.duckduckgo.com/html/';

const ENTITIES = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#x27;': "'", '&#39;': "'", '&nbsp;': ' ' };

function clean(html) {
  return html
    .replace(/<[^>]+>/g, '')
    .replace(/&(?:amp|lt|gt|quot|nbsp|#x27|#39);/g, (m) => ENTITIES[m])
    .replace(/\s+/g, ' ')
    .trim();
}

// DuckDuckGo wraps result links in a redirect: //duckduckgo.com/l/?uddg=<encoded url>
function realUrl(href) {
  const m = href.match(/[?&]uddg=([^&]+)/);
  return m ? decodeURIComponent(m[1]) : href;
}

// Extracts { title, url, snippet } from the HTML result page of DuckDuckGo.
function parseResults(html) {
  const results = [];
  const blocks = html.split(/<div[^>]+class="[^"]*\bresult\b[^"]*"/).slice(1);
  for (const block of blocks) {
    const link = block.match(/<a[^>]+class="result__a"[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/);
    const snippet = block.match(/<a[^>]+class="result__snippet"[^>]*>([\s\S]*?)<\/a>/);
    if (!link || !snippet) continue;
    results.push({ title: clean(link[2]), url: realUrl(link[1]), snippet: clean(snippet[1]) });
  }
  return results;
}

async function search(query, limit = 6) {
  const res = await fetch(DDG_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      'User-Agent': 'Mozilla/5.0 (compatible; calories-app)',
    },
    body: new URLSearchParams({ q: query, kl: 'de-de' }).toString(),
    signal: AbortSignal.timeout(10000),
  });
  if (!res.ok) throw new Error(`Websuche antwortete mit HTTP ${res.status}`);
  return parseResults(await res.text()).slice(0, limit);
}

module.exports = { search, parseResults };
