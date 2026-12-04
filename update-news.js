const Parser = require('rss-parser');
const fs     = require('fs');
const path   = require('path');

const FETCH_HEADERS = {
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
    'Accept': 'application/rss+xml, application/xml, text/xml, */*',
};

const parser = new Parser({
    customFields: {
        item: [
            ['media:thumbnail', 'mediaThumbnail'],
            ['media:content',   'mediaContent'],
            ['enclosure',       'enclosure'],
        ]
    }
});

// Single source of truth for categories + RSS feeds — edit categories.json,
// not this object. worker.js reads the same file via `npm run build:worker`.
const categoriesConfig = JSON.parse(fs.readFileSync(path.join(__dirname, 'categories.json'), 'utf8'));
const categories = Object.fromEntries(
    Object.entries(categoriesConfig).map(([key, cfg]) => [key, cfg.feeds])
);

const MAX_PER_CAT    = 30;
// Same as worker.js: strikes keep more so next week's announcements survive.
const CAT_LIMITS     = { strikes: 60 };
const MAX_PER_SOURCE = 15;

function extractImage(item) {
    const t = item.mediaThumbnail;
    if (t) {
        const url = typeof t === 'string' ? t : (t?.$?.url || t?.url);
        if (url && url.startsWith('http')) return url;
    }
    const mc = item.mediaContent;
    if (mc) {
        const url = typeof mc === 'string' ? mc : (mc?.$ ?.url || mc?.url);
        if (url && url.startsWith('http')) return url;
    }
    if (item.enclosure?.url?.startsWith('http')) return item.enclosure.url;

    // Many WordPress feeds (Newsit, Iefimerida, In.gr, ...) embed the featured
    // image as a plain <img> inside the description/content HTML instead of
    // using media:thumbnail/enclosure — fall back to scraping it from there.
    const html = item['content:encoded'] || item.content || item.summary || '';
    const imgMatch = html.match(/<img[^>]+src=["']([^"']+)["']/i);
    if (imgMatch && imgMatch[1].startsWith('http')) return imgMatch[1];

    return '';
}

// Unboxholics ships `<link />https://unboxholics.com</link>`, which the strict
// XML parser rejects; worker.js parses with regexes so it's unaffected live.
async function fetchFeed(url) {
    const res = await fetch(url, { headers: FETCH_HEADERS, signal: AbortSignal.timeout(10000) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const xml = (await res.text()).replace(/<link\s*\/>(?=[^<]*<\/link>)/g, '<link>');
    return parser.parseString(xml);
}

async function fetchCategory(catKey, sources) {
    const results = await Promise.allSettled(
        sources.map(async src => {
            try {
                const feed = await fetchFeed(src.url);
                const articles = feed.items.slice(0, MAX_PER_SOURCE).map(item => ({
                    title:       (item.title || '').replace(/<[^>]+>/g, '').trim(),
                    link:        item.link || item.guid || '',
                    image:       extractImage(item),
                    description: (item.contentSnippet || item.summary || item.content || '').slice(0, 250),
                    date:        item.isoDate || item.pubDate || new Date().toISOString(),
                    source:      src.name,
                })).filter(a => a.title && a.link);
                console.log(`  OK  ${src.name}: ${articles.length}`);
                return articles;
            } catch (e) {
                console.log(`  ERR ${src.name}: ${e.message}`);
                return [];
            }
        })
    );

    let all = results.flatMap(r => r.status === 'fulfilled' ? r.value : []);
    all.sort((a, b) => new Date(b.date) - new Date(a.date));
    const seen = new Set();
    return all.filter(a => !seen.has(a.link) && seen.add(a.link)).slice(0, CAT_LIMITS[catKey] || MAX_PER_CAT);
}

async function main() {
    console.log('Fetching news...\n');
    const out = {};

    for (const [cat, sources] of Object.entries(categories)) {
        console.log(`[${cat}]`);
        out[cat] = await fetchCategory(cat, sources);
        console.log(`  → ${out[cat].length} articles\n`);
    }

    const total = Object.values(out).reduce((s, a) => s + a.length, 0);
    fs.writeFileSync(
        path.join(__dirname, 'news.json'),
        JSON.stringify(out, null, 2),
        'utf8'
    );
    console.log(`Done! ${total} total articles saved to news.json`);
}

// Some feeds leave sockets open after responding, which keeps Node alive
// indefinitely once news.json is already written.
main()
    .then(() => process.exit(0))
    .catch(e => { console.error(e); process.exit(1); });
