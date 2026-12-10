// ============================================================
//  CaptainNews Worker — v7
//  - Όλες οι κατηγορίες παράλληλα (δεν κρεμάει)
//  - Χωρίς image scraping (CPU safe)
//  - Images μόνο από RSS feed data
// ============================================================

const categories = {
    "greece_news": [
        { name: "Protothema", url: "https://www.protothema.gr/rss/" },
        { name: "Ertnews",    url: "https://www.ertnews.gr/feed/" },
        { name: "Iefimerida", url: "https://www.iefimerida.gr/rss.xml" },
        { name: "Newsit",     url: "https://www.newsit.gr/feed/" },
        { name: "In.gr",      url: "https://www.in.gr/feed/" },
    ],
    "politics_greece": [
        { name: "Protothema", url: "https://www.protothema.gr/politics/rss/" },
        { name: "Newsit",     url: "https://www.newsit.gr/category/politikh/feed/" },
        { name: "In.gr",      url: "https://www.in.gr/politics/feed/" },
    ],
    "world_politics": [
        { name: "BBC World",    url: "https://feeds.bbci.co.uk/news/world/rss.xml" },
        { name: "In.gr World",  url: "https://www.in.gr/world/feed/" },
        { name: "ABC Intl",     url: "https://abcnews.go.com/abcnews/internationalheadlines" },
        { name: "The Guardian", url: "https://www.theguardian.com/politics/rss" },
        { name: "The Hill",     url: "https://thehill.com/homenews/feed/" },
    ],
    "sports": [
        { name: "Newsbeast", url: "https://www.newsbeast.gr/sports/feed" },
        { name: "Newsit",    url: "https://www.newsit.gr/category/athlitika/feed/" },
        { name: "In.gr",     url: "https://www.in.gr/sports/feed/" },
    ],
    "technology": [
        { name: "Techgear",    url: "https://www.techgear.gr/feed/" },
        { name: "Techblog",    url: "https://techblog.gr/feed/" },
        { name: "Techmaniacs", url: "https://techmaniacs.gr/feed/" },
        { name: "IGuru",       url: "https://iguru.gr/feed/" },
    ],
    "music": [
        { name: "Mad TV",    url: "https://mad.tv/feed/" },
        { name: "Popaganda", url: "https://popaganda.gr/category/music/feed" },
        { name: "Monopoli",  url: "https://www.monopoli.gr/tag/mousiki/feed" },
    ],
    "gossip": [
        { name: "Newsbeast", url: "https://www.newsbeast.gr/lifestyle/feed" },
        { name: "Newsit",    url: "https://www.newsit.gr/category/lifestyle/feed/" },
    ],
    "gaming": [
        { name: "Unboxholics", url: "https://unboxholics.com/feed" },
        { name: "Gameslife",   url: "https://gameslife.gr/feed/" },
        { name: "VG24",        url: "https://www.vg24.gr/feed/" },
        { name: "Ragequit",    url: "https://ragequit.gr/feed/" },
    ],
    "cinema": [
        { name: "FreeCinema",  url: "https://freecinema.gr/feed/" },
        { name: "Cinepivates", url: "https://cinepivates.gr/feed/" },
        { name: "Protothema",  url: "https://www.protothema.gr/culture/rss/" },
        { name: "Newsit",      url: "https://www.newsit.gr/category/politismos/feed/" },
    ],
    "strikes": [
        { name: "Efsyn",        url: "https://www.efsyn.gr/tag/stasi-ergasias/rss" },
        { name: "Efsyn",        url: "https://www.efsyn.gr/tag/apergia/rss" },
        { name: "CNN.gr",       url: "https://www.cnn.gr/tag/stasi-ergasias?format=feed" },
        { name: "CNN.gr",       url: "https://www.cnn.gr/tag/apergia?format=feed" },
        { name: "Newsbeast",    url: "https://www.newsbeast.gr/tag/stasi-ergasias/feed" },
        { name: "Newsbeast",    url: "https://www.newsbeast.gr/tag/apergia/feed" },
        { name: "Ertnews",      url: "https://www.ertnews.gr/tag/stasi-ergasias/feed/" },
        { name: "Ertnews",      url: "https://www.ertnews.gr/tag/apergia/feed/" },
        { name: "Naftemporiki", url: "https://www.naftemporiki.gr/tag/apergia/feed/" },
    ]
};

const FETCH_HEADERS = {
    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
    "Accept": "application/rss+xml, application/atom+xml, application/xml, text/xml, */*",
    "Accept-Language": "en-US,en;q=0.9,el;q=0.8"
};

const CORS_HEADERS = {
    "Access-Control-Allow-Origin":  "*",
    "Access-Control-Allow-Methods": "GET, HEAD, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type"
};

const MAX_PER_CAT    = 30;
// Strikes keep more: an announcement for next week must survive a strike day's flood of coverage.
const CAT_LIMITS     = { strikes: 60 };
const MAX_PER_SOURCE = 15;
const FETCH_MS       = 8000;

// ─── Fetch με timeout ───
async function safeFetch(url, ms = FETCH_MS) {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), ms);
    try {
        const res = await fetch(url, { headers: FETCH_HEADERS, signal: ctrl.signal });
        clearTimeout(t);
        return res;
    } catch (e) {
        clearTimeout(t);
        throw e;
    }
}

// ─── XML helpers ───
const unwrap = s => (s || "").replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1").trim();

function getTag(xml, tag) {
    const t = tag.replace(":", "\\:");
    const m = xml.match(new RegExp(`<${t}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${t}>`, "i"));
    return m ? unwrap(m[1]) : null;
}

function extractLink(item) {
    const a = item.match(/<link[^>]+href=["']([^"']+)["']/i);
    if (a) return a[1].trim();
    const r = item.match(/<link>\s*(https?:\/\/[^<\s]+)\s*<\/link>/i);
    if (r) return r[1].trim();
    const g = item.match(/<guid[^>]*>\s*(https?:\/\/[^<\s]+)\s*<\/guid>/i);
    if (g) return g[1].trim();
    return null;
}

// ─── Image extraction από RSS data μόνο ───
const goodImg = url =>
    url &&
    typeof url === "string" &&
    url.startsWith("http") &&
    !/\/(1x1|pixel|spacer|blank|tracking)\./i.test(url) &&
    !/\.svg(\?|$)/i.test(url);

function extractImage(item) {
    const mt = item.match(/<media:thumbnail[^>]+url=["']([^"']+)["']/i);
    if (mt && goodImg(mt[1])) return mt[1];

    const mc = item.match(/<media:content[^>]+url=["']([^"']+)["']/i);
    if (mc && goodImg(mc[1])) return mc[1];

    const e1 = item.match(/<enclosure[^>]+type=["']image\/[^"']*["'][^>]+url=["']([^"']+)["']/i)
            || item.match(/<enclosure[^>]+url=["']([^"']+)["'][^>]+type=["']image\/[^"']*["']/i);
    if (e1 && goodImg(e1[1])) return e1[1];

    const e2 = item.match(/<enclosure[^>]+url=["']([^"']+)["']/i);
    if (e2 && goodImg(e2[1])) return e2[1];

    const og = item.match(/property=["']og:image["'][^>]*content=["']([^"']+)["']/i)
            || item.match(/content=["']([^"']+)["'][^>]*property=["']og:image["']/i);
    if (og && goodImg(og[1])) return og[1];

    const ds = item.match(/data-src=["'](https?:\/\/[^"']+\.(jpg|jpeg|png|webp)[^"']*)["']/i);
    if (ds && goodImg(ds[1])) return ds[1];

    const ss = item.match(/srcset=["'](https?:\/\/[^"'\s,]+)/i);
    if (ss && goodImg(ss[1])) return ss[1];

    for (const m of item.matchAll(/<img[^>]+src=["'](https?:\/\/[^"']+)["']/gi))
        if (goodImg(m[1]) && !/logo|icon|avatar|pixel|1x1|blank|spinner/i.test(m[1])) return m[1];

    return null;
}

// ─── Strip HTML ───
function strip(html) {
    return (html || "")
        .replace(/<script[\s\S]*?<\/script>/gi, "")
        .replace(/<style[\s\S]*?<\/style>/gi, "")
        .replace(/<[^>]+>/gm, " ")
        .replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<")
        .replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#\d+;/g, "")
        .replace(/\s{2,}/g, " ").trim();
}

// ─── Parse ένα feed ───
async function parseFeed(source) {
    let xml;
    try {
        const res = await safeFetch(source.url);
        if (!res?.ok) { console.log(`SKIP ${source.name} → ${res?.status}`); return { articles: [], failed: `${source.name} → HTTP ${res?.status}` }; }
        xml = await res.text();
    } catch (e) { console.log(`FAIL ${source.name}: ${e.message}`); return { articles: [], failed: `${source.name} → ${e.message}` }; }

    if (!xml || xml.length < 100) { console.log(`EMPTY ${source.name}`); return { articles: [], failed: `${source.name} → empty response` }; }

    const isAtom = /<entry\b/i.test(xml);
    const tag = isAtom ? "entry" : "item";
    const items = xml.match(new RegExp(`<${tag}[\\s\\S]*?<\\/${tag}>`, "g")) || [];

    if (!items.length) { console.log(`NO_ITEMS ${source.name}`); return { articles: [], failed: `${source.name} → no items found` }; }

    const articles = [];
    for (const item of items.slice(0, MAX_PER_SOURCE)) {
        const title = getTag(item, "title");
        if (!title?.trim()) continue;
        const link = extractLink(item);
        if (!link) continue;

        const desc = strip(
            getTag(item, "content:encoded") || getTag(item, "content") ||
            getTag(item, "summary")         || getTag(item, "description") || ""
        ).slice(0, 250);

        const dateStr = getTag(item, "pubDate") || getTag(item, "published") ||
                        getTag(item, "updated") || getTag(item, "dc:date") || "";
        const date = isNaN(new Date(dateStr)) ? new Date() : new Date(dateStr);

        articles.push({
            title:       strip(title),
            link,
            image:       extractImage(item) || "",
            description: desc,
            date:        date.toISOString(),
            source:      source.name
        });
    }

    console.log(`OK ${source.name}: ${articles.length}`);
    return { articles, failed: null };
}

// ─── Fetch όλες οι κατηγορίες ΠΑΡΑΛΛΗΛΑ ───
async function fetchAll() {
    const catEntries = Object.entries(categories);

    const failed = [];

    const catResults = await Promise.allSettled(
        catEntries.map(([cat, sources]) =>
            Promise.allSettled(sources.map(parseFeed)).then(results => {
                const catFailed = [];
                let all = [];
                results.forEach(r => {
                    if (r.status === "fulfilled") {
                        if (r.value.failed) catFailed.push(r.value.failed);
                        all = all.concat(r.value.articles || []);
                    }
                });
                all.sort((a, b) => new Date(b.date) - new Date(a.date));
                const seen = new Set();
                const articles = all
                    .filter(a => !seen.has(a.link) && seen.add(a.link))
                    .slice(0, CAT_LIMITS[cat] || MAX_PER_CAT);
                console.log(`DONE ${cat}: ${articles.length}`);
                return [cat, articles, catFailed];
            })
        )
    );

    const out = {};
    catResults.forEach(r => {
        if (r.status === "fulfilled") {
            const [cat, articles, catFailed] = r.value;
            out[cat] = articles;
            failed.push(...catFailed);
        }
    });
    return { data: out, failed };
}

// ─── Strikes parser ───
// Inlined from js/strikes.js by `npm run build:worker`: edit that file, not this block.
// BEGIN strikes.js
// ─── Strikes board: "what's on strike today / tomorrow / next days" ───────────
//
// Reads the strike articles (category "strikes") and works out, from the title
// and the start of the description, WHEN each strike is and WHICH services it
// hits (Μετρό, πλοία, σχολεία …). Feeds only give headlines, so this is a
// best-effort reading of the text; the board says so and links to the source.
//
// Pure: no DOM, no imports. The same file is used by
//   - js/main.js                 (renders the board on /apergies)
//   - functions/_middleware.js   (server-side board + dated <title> for Google)
//   - worker.js                  (new-strike alerts; inlined by npm run build:worker,
//                                 which strips the `export` keywords)

const STRIKES_TZ = 'Europe/Athens';

const STRIKE_WORDS = /απεργ|σταση εργασιας|στασεις εργασιας|στασεων εργασιας|κινητοποιησ|χειροφρενο|δεμενα τα πλοια|αποχη/;

// Strikes abroad come through the same tag feeds; they don't affect readers here.
const FOREIGN_WORDS = /γαλλ|γερμαν|ιταλ|ισπαν|βελγ|βρεταν|αγγλι|λονδιν|παρισ|eurostar|μπαγκλαντ|πορτογαλ|ολλανδ|τουρκ|ισραηλ|αργεντιν|βραζιλ|καναδ|αυστραλ|σουηδ|φινλανδ|νορβηγ|(?<![α-ω])ηπα(?![α-ω])|αμερικ/;

// Order here is the order the chips are shown in.
const STRIKE_MODES = [
    ['Γενική απεργία', /γενικη απεργια|πανελλαδικη απεργια|γσεε/],
    ['Μετρό',          /(?<![α-ω])μετρο(?![α-ω])/],
    ['ΗΣΑΠ',           /ησαπ|ηλεκτρικ|γραμμη 1(?!\d)/],
    ['Τραμ',           /(?<![α-ω])τραμ(?![α-ω])/],
    ['Λεωφορεία',      /λεωφορει|τρολει|(?<![α-ω])οσυ(?![α-ω])|οασα|οασθ/],
    ['Τρένα',          /τρεν[αου]|hellenic train|προαστιακ|σιδηροδρομ/],
    ['Ταξί',           /(?<![α-ω])ταξι(?![α-ω])|σατα/],
    ['Πλοία',          /πλοι[αο]|πλοιων|ναυτεργατ|ακτοπλο|(?<![α-ω])πνο(?![α-ω])|πενεν/],
    ['Πτήσεις',        /πτησ|πτησε|αεροδρομ|ελεγκτ|οσυπα/],
    ['Δημόσιο',        /αδεδυ|δημοσιο(?![α-ω])|δημοσιου|δημοσιοι υπαλληλ/],
    ['Σχολεία',        /ολμε|(?<![α-ω])δοε(?![α-ω])|εκπαιδευτικ|σχολει/],
    ['Νοσοκομεία',     /νοσοκομει|ποεδην|γιατρ|οενγε|(?<![α-ω])εινα(?![α-ω])/],
    ['Δήμοι',          /ποε-οτα|ποε οτα|(?<![α-ω])δημ(?:ων|ους|οι)(?![α-ω])|σκουπιδ/],
    ['Δικαστήρια',     /δικηγορ|δικαστικ/],
    ['ΜΜΕ',            /δημοσιογραφ|εσηεα/],
];

// Present-tense titles: the strike is happening the day the article came out.
const LIVE_WORDS = /πως κινουνται|πως λειτουργ|σε εξελιξη|δεμενα|χειροφρενο|ακινητοποιημεν|χωρις (?:μετρο|ταξι|πλοια|λεωφορεια|τρενα|μμμ)|ξεκινησαν οι κινητοποιησ|σημερινη απεργ/;

const MONTH_STEMS = [
    ['ιανουαρ', 1], ['φεβρουαρ', 2], ['μαρτ', 3], ['απριλ', 4], ['μαι', 5], ['ιουν', 6],
    ['ιουλ', 7], ['αυγουστ', 8], ['σεπτεμβρ', 9], ['οκτωβρ', 10], ['νοεμβρ', 11], ['δεκεμβρ', 12],
];
const MONTH_RE = new RegExp(`(?<!\\d)(\\d{1,2})(?:η)?\\s+(${MONTH_STEMS.map(m => m[0]).join('|')})[α-ω]*`, 'g');
const NUMERIC_RE = /(?<![\d/.])(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?(?![\d/])/g;
const WEEKDAYS = [['κυριακη', 0], ['δευτερα', 1], ['τριτη', 2], ['τεταρτη', 3], ['πεμπτη', 4], ['παρασκευη', 5], ['σαββατο', 6]];

// ─── Small helpers ───

const strikesNorm = s => String(s || '')
    .replace(/<[^>]+>/g, ' ')
    .toLowerCase()
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/\s+/g, ' ');

const strikesEsc = s => String(s ?? '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');

const strikesSafeUrl = u => (/^https?:\/\//i.test(String(u ?? '').trim()) ? String(u).trim() : '#');

const DAY_FMT = new Intl.DateTimeFormat('en-CA', { timeZone: STRIKES_TZ, year: 'numeric', month: '2-digit', day: '2-digit' });

// 'YYYY-MM-DD' of a moment, in Athens time
const athensDay = d => DAY_FMT.format(new Date(d));

const keyToDate = key => new Date(`${key}T12:00:00Z`);
const addDays = (key, n) => { const d = keyToDate(key); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const makeKey = (y, m, d) => `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
const validDay = (y, m, d) => { const x = new Date(Date.UTC(y, m - 1, d)); return x.getUTCMonth() === m - 1 && x.getUTCDate() === d; };

const WEEKDAY_FMT = new Intl.DateTimeFormat('el-GR', { timeZone: 'UTC', weekday: 'long' });
const WEEKDAY_SHORT_FMT = new Intl.DateTimeFormat('el-GR', { timeZone: 'UTC', weekday: 'short' });
const LONG_FMT = new Intl.DateTimeFormat('el-GR', { timeZone: 'UTC', day: 'numeric', month: 'long' });

const shortDay = key => { const [, m, d] = key.split('-'); return `${+d}/${+m}`; };
// "Πέμπτη 4/12"
const strikesDayLabel = key => `${WEEKDAY_FMT.format(keyToDate(key))} ${shortDay(key)}`;
// "Πέμπτη 4 Δεκεμβρίου"
const strikesLongDay = key => `${WEEKDAY_FMT.format(keyToDate(key))} ${LONG_FMT.format(keyToDate(key))}`;

// ─── Reading one article ───

// Dates written in `text`, as day keys, relative to the day the article came out.
function datesIn(text, pubKey) {
    const [py] = pubKey.split('-').map(Number);
    const found = [];
    const push = (y, m, d) => {
        if (!validDay(y, m, d)) return;
        let key = makeKey(y, m, d);
        // "5 Ιανουαρίου" written in late December is next year
        if (key < addDays(pubKey, -10)) {
            if (!validDay(y + 1, m, d)) return;
            key = makeKey(y + 1, m, d);
        }
        // anything far from the publication date is history or a typo, not a strike date
        if (key < addDays(pubKey, -1) || key > addDays(pubKey, 120)) return;
        found.push(key);
    };

    for (const m of text.matchAll(MONTH_RE)) {
        const month = MONTH_STEMS.find(([stem]) => m[2] === stem)?.[1];
        if (month) push(py, month, +m[1]);
    }
    for (const m of text.matchAll(NUMERIC_RE)) {
        const day = +m[1], month = +m[2];
        if (month < 1 || month > 12 || day < 1) continue;
        const year = m[3] ? (m[3].length === 2 ? 2000 + +m[3] : +m[3]) : py;
        push(year, month, day);
    }
    // "αύριο Πέμπτη 3 Δεκεμβρίου": the written date already says which day, and the
    // feed's pubDate may be hours off, so σήμερα/αύριο only count on their own or as
    // the start of a range ("από σήμερα έως 23 Δεκεμβρίου").
    if (!found.length || /(?<![α-ω])(?:εως|μεχρι)(?![α-ω])/.test(text)) {
        if (/(?<![α-ω])σημερα(?![α-ω])/.test(text)) found.push(pubKey);
        if (/(?<![α-ω])αυριο(?![α-ω])/.test(text)) found.push(addDays(pubKey, 1));
        if (/(?<![α-ω])μεθαυριο(?![α-ω])/.test(text)) found.push(addDays(pubKey, 2));
    }

    // A bare weekday ("απεργία την Τρίτη") only when nothing more precise was written.
    if (!found.length) {
        const pubDow = keyToDate(pubKey).getUTCDay();
        for (const [name, dow] of WEEKDAYS) {
            if (new RegExp(`(?<![α-ω])${name}(?![α-ω])`).test(text)) {
                found.push(addDays(pubKey, (dow - pubDow + 7) % 7));
                break;
            }
        }
    }
    return [...new Set(found)].sort();
}

// { from, to, modes } for a strike article, or null when it isn't one we can place.
function readStrike(article) {
    if (!article?.title || !article.date || isNaN(new Date(article.date))) return null;
    const title = strikesNorm(article.title);
    const lead  = strikesNorm(String(article.description || '').slice(0, 300));
    const both  = `${title} ${lead}`;

    if (!STRIKE_WORDS.test(both)) return null;
    if (FOREIGN_WORDS.test(title)) return null;

    const pubKey = athensDay(article.date);
    // The title is the most reliable place for the date; fall back to the description.
    let dates = datesIn(title, pubKey);
    if (!dates.length) dates = datesIn(lead, pubKey);
    // Live coverage ("Πώς κινούνται τα ΜΜΜ", "Σε εξέλιξη η απεργία") is about the day it was written.
    if (!dates.length && LIVE_WORDS.test(title)) dates = [pubKey];
    if (!dates.length) return null;

    const isRange = dates.length > 1 && /(?<![α-ω])(?:εως|μεχρι)(?![α-ω])/.test(both);
    const modes = STRIKE_MODES.filter(([, re]) => re.test(both)).map(([name]) => name);
    return { dates, isRange, from: dates[0], to: dates[dates.length - 1], modes };
}

// ─── All upcoming strikes ───

// One entry per strike (articles about the same day + same services are merged),
// only strikes still to come or happening today. `articles` may carry `related`
// (js/dedupe.js); those sources are counted too.
function upcomingStrikes(articles, now = new Date()) {
    const today = athensDay(now);
    const byKey = new Map();

    for (const a of articles || []) {
        const s = readStrike(a);
        if (!s) continue;
        // Separate days ("15/12 και 18/12") are separate strikes; a range is one.
        const spans = s.isRange ? [[s.from, s.to]] : s.dates.map(d => [d, d]);
        for (const [from, to] of spans) {
            if (to < today) continue;
            const key = s.modes.length
                ? `${from}|${to}|${s.modes.join(',')}`
                : `${from}|${to}|${strikesNorm(a.title).slice(0, 60)}`;
            const sources = [a.source, ...(a.related || []).map(r => r.source)].filter(Boolean);
            const prev = byKey.get(key);
            if (!prev) {
                byKey.set(key, { key, from, to, modes: s.modes, title: a.title, link: a.link, date: a.date, sources: new Set(sources) });
            } else {
                sources.forEach(x => prev.sources.add(x));
                if (new Date(a.date) > new Date(prev.date)) Object.assign(prev, { title: a.title, link: a.link, date: a.date });
            }
        }
    }

    // Earliest first; on the same day, the ones naming more services (Μετρό, πλοία …)
    // come first, then the ones more sources report.
    return [...byKey.values()]
        .map(e => ({ ...e, sources: [...e.sources] }))
        .sort((x, y) => x.from.localeCompare(y.from)
            || y.modes.length - x.modes.length
            || y.sources.length - x.sources.length
            || new Date(y.date) - new Date(x.date));
}

// Split into the three board columns.
function strikesByDay(articles, now = new Date()) {
    const today = athensDay(now);
    const tomorrow = addDays(today, 1);
    const events = upcomingStrikes(articles, now);
    return {
        today, tomorrow,
        todayList:    events.filter(e => e.from <= today && e.to >= today),
        tomorrowList: events.filter(e => e.from <= tomorrow && e.to >= tomorrow && !(e.from <= today)),
        laterList:    events.filter(e => e.from > tomorrow),
    };
}

// ─── SEO text (functions/_middleware.js) ───

function strikesSeo(articles, now = new Date()) {
    const { today, todayList, tomorrowList } = strikesByDay(articles, now);
    const modesOf = list => [...new Set(list.flatMap(e => e.modes))];
    const todayModes = modesOf(todayList);
    const day = strikesLongDay(today);

    const title = todayList.length
        ? `Απεργίες σήμερα ${day}: ${todayModes.length ? todayModes.slice(0, 4).join(', ') : 'στάσεις εργασίας'} | CaptainNews.gr`
        : `Απεργίες σήμερα ${day} & επόμενες στάσεις εργασίας | CaptainNews.gr`;

    const parts = [];
    parts.push(todayList.length
        ? `Σήμερα ${day}: ${todayModes.length ? todayModes.join(', ') : todayList.length + ' κινητοποιήσεις'}.`
        : `Σήμερα ${day} δεν έχει ανακοινωθεί απεργία ή στάση εργασίας.`);
    if (tomorrowList.length) {
        const m = modesOf(tomorrowList);
        parts.push(`Αύριο: ${m.length ? m.join(', ') : tomorrowList.length + ' κινητοποιήσεις'}.`);
    }
    parts.push('Απεργίες και στάσεις εργασίας σε ΜΜΜ, πλοία, πτήσεις και δημόσιο, με ενημέρωση κάθε 5 λεπτά.');
    return { title, description: parts.join(' ') };
}

// ─── Board HTML ───

const RED = '#b91c1c';

function eventHtml(e, column) {
    const chips = e.modes.map(m =>
        `<span class="inline-block text-[11px] leading-[16px] font-condensed font-bold uppercase tracking-wide px-[6px] rounded-[4px] text-white" style="background:${RED}">${strikesEsc(m)}</span>`
    ).join('');
    // When the strike isn't just "the day of this column", say which days it covers.
    const span = e.from === e.to
        ? (column === 'later' ? `${WEEKDAY_SHORT_FMT.format(keyToDate(e.from))} ${shortDay(e.from)}` : '')
        : `${shortDay(e.from)} – ${shortDay(e.to)}`;
    const spanHtml = span
        ? `<span class="inline-block text-[11px] leading-[16px] font-condensed font-bold uppercase tracking-wide px-[6px] rounded-[4px] border" style="color:${RED};border-color:${RED}">${strikesEsc(span)}</span>`
        : '';
    const others = e.sources.length - 1;
    return `
        <li class="py-[10px] border-t border-black/10 first:border-t-0 first:pt-0">
            ${chips || spanHtml ? `<div class="flex flex-wrap gap-[4px] mb-[5px]">${spanHtml}${chips}</div>` : ''}
            <a href="${strikesEsc(strikesSafeUrl(e.link))}" target="_blank" rel="noopener noreferrer"
               class="block font-condensed font-bold text-[16px] leading-[20px] text-black hover:text-[#b91c1c] transition-colors">${strikesEsc(e.title)}</a>
            <span class="block mt-[3px] text-[12px] font-condensed text-black/60">${strikesEsc(e.sources[0] || '')}${others > 0 ? ` +${others}` : ''}</span>
        </li>`;
}

function columnHtml(heading, sub, list, column, empty) {
    const max = 6;
    const body = list.length
        ? `<ul>${list.slice(0, max).map(e => eventHtml(e, column)).join('')}</ul>`
        : `<p class="font-condensed text-[15px] text-black/60">${empty}</p>`;
    return `
        <div class="bg-white/70 border border-black/10 rounded-[10px] p-[14px] md:p-[16px]">
            <div class="flex items-baseline justify-between gap-2 mb-[10px]">
                <h3 class="font-label font-medium uppercase text-[24px] leading-[26px]" style="color:${RED}">${heading}</h3>
                <span class="font-condensed font-bold text-[13px] text-black/60">${strikesEsc(sub)}</span>
            </div>
            ${body}
        </div>`;
}

// variant 'wide': full-width band with three columns (server-rendered page top).
// variant 'side': the column next to the timeline (main.js); three across on
// tablets, stacked and sticky on desktop.
function strikesBoardHtml(articles, now = new Date(), variant = 'wide') {
    const { today, tomorrow, todayList, tomorrowList, laterList } = strikesByDay(articles, now);
    const side = variant === 'side';
    // Toggle card; js/push.js shows it (hidden without web push) and flips aria-pressed.
    const pushBtn = `
            <button id="strike-push-btn" type="button" hidden aria-pressed="false"
                    class="group ${side ? 'w-full' : 'w-full sm:w-auto sm:min-w-[340px]'} flex items-center gap-3 text-left bg-white rounded-xl border border-black/10 px-[14px] py-[12px] shadow-sm hover:shadow-md hover:border-[#b91c1c]/40 aria-pressed:border-[#b91c1c]/40 disabled:opacity-60 transition cursor-pointer">
                <span class="shrink-0 w-[38px] h-[38px] rounded-full flex items-center justify-center bg-[#b91c1c]/10 text-[#b91c1c] group-aria-pressed:bg-[#b91c1c] group-aria-pressed:text-white transition-colors">
                    <i class="fa-solid fa-bell text-[16px]"></i>
                </span>
                <span class="flex-1 min-w-0">
                    <span class="push-label block font-condensed font-bold text-[15px] leading-tight text-black">Ειδοποιήσεις για νέες απεργίες</span>
                    <span class="push-sub block font-condensed text-[12px] leading-snug text-black/55 mt-[2px]">Μάθε πρώτος όταν ανακοινώνεται απεργία ή στάση εργασίας</span>
                </span>
                <span aria-hidden="true" class="shrink-0 relative w-[40px] h-[24px] rounded-full bg-zinc-300 group-aria-pressed:bg-[#b91c1c] transition-colors">
                    <span class="absolute top-[2px] left-[2px] w-[20px] h-[20px] rounded-full bg-white shadow transition-transform group-aria-pressed:translate-x-[16px]"></span>
                </span>
            </button>`;
    const columns = `
            ${columnHtml('Σήμερα', strikesDayLabel(today), todayList, 'today', 'Δεν έχει ανακοινωθεί απεργία ή στάση εργασίας για σήμερα.')}
            ${columnHtml('Αύριο', strikesDayLabel(tomorrow), tomorrowList, 'tomorrow', 'Τίποτα ανακοινωμένο για αύριο.')}
            ${columnHtml('Επόμενες μέρες', '', laterList, 'later', 'Τίποτα ανακοινωμένο ακόμα.')}`;
    const note = `<p class="font-condensed text-[12px] text-black/50 mt-[10px]">Οι ημέρες και τα μέσα εντοπίζονται αυτόματα από τα ρεπορτάζ των πηγών. Πριν μετακινηθείς, επιβεβαίωσε στο άρθρο.</p>`;

    if (side) return `
<aside id="strikes-board" class="mb-[18px] lg:mb-0 lg:sticky lg:top-[180px] lg:pt-[10px] lg:max-h-[calc(100vh-200px)] lg:overflow-y-auto no-scrollbar">
    <div class="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 mb-[10px]">
        <h2 class="font-label font-medium uppercase text-black text-[24px] leading-[26px]">Σήμερα &amp; αύριο</h2>
        <span class="font-condensed text-[12px] text-black/60">ενημέρωση κάθε 5 λεπτά</span>
    </div>
    <div class="grid grid-cols-1 md:grid-cols-3 lg:grid-cols-1 gap-[12px]">${columns}
    </div>
    <div class="mt-[12px]">${pushBtn}</div>
    ${note}
</aside>`;

    return `
<section id="strikes-board" class="pb-[10px]" style="background-color:#F7F3EE">
    <div class="gg-container pt-[16px]">
        <div class="flex flex-wrap items-end justify-between gap-3 mb-[14px]">
            <div>
                <h2 class="font-label font-medium uppercase text-black text-[26px] leading-[28px] md:text-[36px] md:leading-[38px]">Απεργίες σήμερα &amp; αύριο</h2>
                <p class="font-condensed text-[13px] text-black/60 mt-[4px]">${strikesEsc(strikesLongDay(today))} · ενημέρωση κάθε 5 λεπτά</p>
            </div>${pushBtn}
        </div>
        <div class="grid grid-cols-1 md:grid-cols-3 gap-[14px]">${columns}
        </div>
        ${note}
    </div>
</section>`;
}
// END strikes.js

// ─── Alerts: Telegram channel + web push ───
//
// After every /update, strikes that weren't seen before (js/strikes.js reads the
// day and services from the headlines) go out once:
//   - to the Telegram channel, if TELEGRAM_BOT_TOKEN + TELEGRAM_CHAT_ID are set
//   - as a web push, if VAPID_PRIVATE_JWK is set. Sending happens in /push (its
//     own cron call): /update already spends ~42 of the 50 subrequests the free
//     plan allows per run on the feeds, and every push is one more request.
// Plus a morning digest to Telegram, on the first update after 07:30.
//
// KV writes stay low: state is written only when something changed (a new
// strike, the daily digest), never on a quiet update.

const SITE        = "https://captainnews.gr";
const PUSH_BATCH  = 45;   // pushes per /push call (free plan: 50 subrequests per run)
const DIGEST_TIME = "07:30";

// Push endpoints we accept: the browsers' push services, nothing else.
const PUSH_HOSTS = /^(?:fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|push\.services\.mozilla\.com|web\.push\.apple\.com|[a-z0-9-]+\.notify\.windows\.com)$/;
const ALLOWED_ORIGINS = /^(?:https:\/\/(?:www\.)?captainnews\.gr|https:\/\/[a-z0-9-]+\.captainnews\.pages\.dev|http:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?)$/;

const json = (obj, status = 200) => new Response(JSON.stringify(obj, null, 2), {
    status, headers: { "Content-Type": "application/json; charset=utf-8", ...CORS_HEADERS }
});

const tgEsc = s => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

const HM_FMT = new Intl.DateTimeFormat("en-GB", { timeZone: STRIKES_TZ, hour: "2-digit", minute: "2-digit", hourCycle: "h23" });

// "Πέμπτη 4/12" or "1/12 – 23/12"
const strikeWhen = e => e.from === e.to ? strikesDayLabel(e.from) : `${shortDay(e.from)} – ${shortDay(e.to)}`;

async function telegram(env, text) {
    if (!env.TELEGRAM_BOT_TOKEN || !env.TELEGRAM_CHAT_ID) return false;
    try {
        const res = await fetch(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/sendMessage`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                chat_id: env.TELEGRAM_CHAT_ID, text, parse_mode: "HTML",
                link_preview_options: { is_disabled: true }
            })
        });
        if (!res.ok) console.log("telegram:", res.status, await res.text());
        return res.ok;
    } catch (e) {
        console.log("telegram:", e.message);
        return false;
    }
}

function digestText(data, today, todayStrikes) {
    const headlines = (data.greece_news || []).slice(0, 5)
        .map(a => `• ${tgEsc(a.title)}`).join("\n");
    const modes = [...new Set(todayStrikes.flatMap(e => e.modes))];
    const strikes = todayStrikes.length
        ? `🚧 <b>Απεργίες σήμερα:</b> ${tgEsc(modes.length ? modes.join(", ") : todayStrikes.length + " κινητοποιήσεις")}\n👉 ${SITE}/apergies`
        : "🚧 Καμία ανακοινωμένη απεργία για σήμερα.";
    return `☀️ <b>Καλημέρα! ${tgEsc(strikesLongDay(today))}</b>\n\n📰 <b>Τα θέματα του πρωινού</b>\n${headlines}\n\n${strikes}\n\n👉 Όλες οι ειδήσεις: ${SITE}`;
}

async function runAlerts(env, data, now = new Date()) {
    if (!env.TELEGRAM_BOT_TOKEN && !env.VAPID_PRIVATE_JWK) return "disabled";

    const saved = await env.NEWS_KV.get("alerts_state", "json");
    // First run: remember what's already out there without announcing all of it.
    const state = saved || { notified: {}, digest: null };
    const result = { new_strikes: 0, telegram: 0, push_queued: false, digest: false, first_run: !saved };
    let changed = !saved;

    const today  = athensDay(now);
    const events = upcomingStrikes(data.strikes || [], now);
    // One alert per day + service: on a strike day dozens of reports mention the
    // Μετρό in different combinations, and only the first one is news. Reports with
    // no recognised service (commentary, rallies) never alert.
    const alertKeys = e => e.modes.map(m => `${e.from}|${m}`);
    const fresh  = events.filter(e => e.modes.length && alertKeys(e).some(k => !state.notified[k]));
    for (const e of fresh) for (const k of alertKeys(e)) state.notified[k] = e.to;
    for (const [k, to] of Object.entries(state.notified)) if (to < today) delete state.notified[k];
    if (fresh.length) changed = true;

    if (saved && fresh.length) {
        result.new_strikes = fresh.length;
        const lines = fresh.slice(0, 5).map(e =>
            `📅 <b>${tgEsc(strikeWhen(e))}</b>${e.modes.length ? " · " + tgEsc(e.modes.join(", ")) : ""}\n${tgEsc(e.title)}`
        );
        const head = fresh.length === 1 ? "Νέα απεργία" : `Νέες απεργίες (${fresh.length})`;
        if (await telegram(env, `🚨 <b>${head}</b>\n\n${lines.join("\n\n")}\n\n👉 ${SITE}/apergies`)) result.telegram++;

        if (env.VAPID_PRIVATE_JWK) {
            const first = fresh[0];
            const note = {
                id: now.getTime(),
                title: `🚨 ${strikeWhen(first)}: ${first.modes.length ? first.modes.slice(0, 3).join(", ") : "απεργία"}`,
                body: first.title + (fresh.length > 1 ? ` (+${fresh.length - 1} ακόμα)` : ""),
                url: "/apergies"
            };
            await env.NEWS_KV.put("push_latest", JSON.stringify(note));
            await env.NEWS_KV.put("push_pending", JSON.stringify({ id: note.id, cursor: null }));
            result.push_queued = true;
        }
    }

    // Morning digest is Telegram-only: without the Telegram secrets it doesn't run at all.
    const telegramOn = !!(env.TELEGRAM_BOT_TOKEN && env.TELEGRAM_CHAT_ID);
    if (telegramOn && state.digest !== today && HM_FMT.format(now) >= DIGEST_TIME) {
        state.digest = today;
        changed = true;
        if (saved) {
            const todayStrikes = events.filter(e => e.from <= today && e.to >= today);
            if (await telegram(env, digestText(data, today, todayStrikes))) { result.telegram++; result.digest = true; }
        }
    }

    if (changed) await env.NEWS_KV.put("alerts_state", JSON.stringify(state));
    return result;
}

// ─── Web push (VAPID, no payload: the service worker fetches /push-latest) ───

const b64url = bytes => btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const b64urlDecode = s => Uint8Array.from(
    atob(s.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - s.length % 4) % 4)), c => c.charCodeAt(0)
);

async function sha256hex(text) {
    const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
    return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, "0")).join("");
}

async function vapidJwt(key, aud) {
    const enc = obj => b64url(new TextEncoder().encode(JSON.stringify(obj)));
    const unsigned = `${enc({ typ: "JWT", alg: "ES256" })}.${enc({
        aud, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: `${SITE}/contact`
    })}`;
    const sig = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, new TextEncoder().encode(unsigned));
    return `${unsigned}.${b64url(new Uint8Array(sig))}`;
}

async function sendPushBatch(env) {
    if (!env.VAPID_PRIVATE_JWK) return { status: "disabled" };
    const pending = await env.NEWS_KV.get("push_pending", "json");
    if (!pending) return { status: "idle" };

    const jwk = JSON.parse(env.VAPID_PRIVATE_JWK);
    const key = await crypto.subtle.importKey("jwk", { kty: "EC", crv: "P-256", x: jwk.x, y: jwk.y, d: jwk.d },
        { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
    const pub = b64url(new Uint8Array([4, ...b64urlDecode(jwk.x), ...b64urlDecode(jwk.y)]));

    const list = await env.NEWS_KV.list({ prefix: "sub:", cursor: pending.cursor || undefined, limit: PUSH_BATCH });
    const jwts = new Map();   // one signed token per push service
    let sent = 0, gone = 0, failed = 0;

    await Promise.all(list.keys.map(async k => {
        const endpoint = k.metadata?.e;
        if (!endpoint) return;
        try {
            const aud = new URL(endpoint).origin;
            if (!jwts.has(aud)) jwts.set(aud, vapidJwt(key, aud));
            const res = await fetch(endpoint, {
                method: "POST",
                headers: { Authorization: `vapid t=${await jwts.get(aud)}, k=${pub}`, TTL: "86400", Urgency: "high", "Content-Length": "0" }
            });
            if (res.status === 404 || res.status === 410) { gone++; await env.NEWS_KV.delete(k.name); }
            else if (!res.ok) { failed++; console.log("push:", res.status, aud); }
            else sent++;
        } catch (e) {
            failed++;
            console.log("push:", e.message);
        }
    }));

    if (list.list_complete) await env.NEWS_KV.delete("push_pending");
    else await env.NEWS_KV.put("push_pending", JSON.stringify({ ...pending, cursor: list.cursor }));
    return { status: "ok", sent, gone, failed, done: list.list_complete };
}

async function handleSubscription(req, env, subscribe) {
    if (!ALLOWED_ORIGINS.test(req.headers.get("Origin") || "")) return json({ error: "forbidden" }, 403);
    let endpoint;
    try { ({ endpoint } = await req.json()); } catch { return json({ error: "bad request" }, 400); }
    let url;
    try { url = new URL(endpoint); } catch { return json({ error: "bad endpoint" }, 400); }
    if (url.protocol !== "https:" || !PUSH_HOSTS.test(url.hostname) || endpoint.length > 900)
        return json({ error: "bad endpoint" }, 400);

    const id = `sub:${await sha256hex(endpoint)}`;
    if (subscribe) {
        // Re-subscribing the same browser costs a read, not another write.
        if (!(await env.NEWS_KV.get(id))) await env.NEWS_KV.put(id, "1", { metadata: { e: endpoint } });
    } else {
        await env.NEWS_KV.delete(id);
    }
    return json({ status: "ok" });
}

// ─── Worker entry ───
export default {
    async fetch(req, env) {
        if (req.method === "OPTIONS")
            return new Response(null, { status: 204, headers: CORS_HEADERS });

        const path = new URL(req.url).pathname;
        const token = new URL(req.url).searchParams.get("token");
        const authorized = !!env.UPDATE_TOKEN && token === env.UPDATE_TOKEN;

        if (req.method === "POST" && path === "/subscribe")   return handleSubscription(req, env, true);
        if (req.method === "POST" && path === "/unsubscribe") return handleSubscription(req, env, false);

        // What the service worker shows when a push arrives.
        if (path === "/push-latest") {
            const note = await env.NEWS_KV.get("push_latest");
            return new Response(note || JSON.stringify({ title: "CaptainNews", body: "Νέα ανακοίνωση για απεργία", url: "/apergies" }), {
                headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...CORS_HEADERS }
            });
        }

        // Manual test: queues a test notification; the next /push call (cron or by hand) sends it.
        if (path === "/push-test" && authorized) {
            if (!env.VAPID_PRIVATE_JWK) return json({ status: "disabled", hint: "VAPID_PRIVATE_JWK is not set" });
            const note = {
                id: Date.now(),
                title: "🧪 Δοκιμή · CaptainNews",
                body: "Αν βλέπεις αυτό, οι ειδοποιήσεις για απεργίες δουλεύουν!",
                url: "/apergies"
            };
            await env.NEWS_KV.put("push_latest", JSON.stringify(note));
            await env.NEWS_KV.put("push_pending", JSON.stringify({ id: note.id, cursor: null }));
            return json({ status: "queued", next: "Open /push?token=… now, or wait up to 5 minutes for the cron." });
        }

        // Called by its own cron (e.g. every 5 minutes): sends the queued push, one batch per call.
        if (path === "/push" && authorized) {
            try { return json(await sendPushBatch(env)); }
            catch (e) { return json({ status: "error", message: e.message }, 500); }
        }

        if (path === "/update" && authorized) {
            try {
                const { data, failed } = await fetchAll();
                const now  = new Date().toISOString();

                // One write per update (KV free tier: 1,000 writes/day); /status reads
                // the time back from this metadata instead of a separate key.
                await env.NEWS_KV.put("latest_news", JSON.stringify(data), { metadata: { updated: now } });

                // Alerts must never break the news update itself.
                let alerts;
                try { alerts = await runAlerts(env, data, new Date(now)); }
                catch (e) { alerts = { error: e.message }; console.log("alerts:", e.message); }

                const counts = Object.fromEntries(Object.entries(data).map(([k, v]) => [k, v.length]));
                return new Response(JSON.stringify({
                    status: "ok",
                    total: Object.values(counts).reduce((a, b) => a + b, 0),
                    per_category: counts,
                    failed: failed.length ? failed : "none",
                    alerts,
                    updated_at: now
                }, null, 2), { headers: { "Content-Type": "application/json", ...CORS_HEADERS } });
            } catch (e) {
                return new Response(JSON.stringify({ status: "error", message: e.message }), {
                    status: 500, headers: { "Content-Type": "application/json", ...CORS_HEADERS }
                });
            }
        }

        if (path === "/status") {
            const { value: raw, metadata } = await env.NEWS_KV.getWithMetadata("latest_news");
            const ts = metadata?.updated ?? null;
            if (!raw) return new Response(
                JSON.stringify({ status: "empty", hint: "Call /update first" }),
                { headers: { "Content-Type": "application/json", ...CORS_HEADERS } }
            );
            const counts = Object.fromEntries(Object.entries(JSON.parse(raw)).map(([k, v]) => [k, v.length]));
            return new Response(
                JSON.stringify({ status: "ok", last_updated: ts, per_category: counts }),
                { headers: { "Content-Type": "application/json", ...CORS_HEADERS } }
            );
        }

        // Default: serve from KV
        const raw = await env.NEWS_KV.get("latest_news");
        if (!raw) return new Response(
            JSON.stringify({ error: "No data. Call /update first." }),
            { status: 503, headers: { "Content-Type": "application/json", ...CORS_HEADERS } }
        );
        return new Response(raw, {
            headers: {
                "Content-Type": "application/json; charset=utf-8",
                "Cache-Control": "public, max-age=300",
                ...CORS_HEADERS
            }
        });
    },

    // Cron: κάθε 5 λεπτά
    // async scheduled(event, env, ctx) {
    //     ctx.waitUntil(
    //         fetchAll().then(async ({ data, failed }) => {
    //             await env.NEWS_KV.put("latest_news",  JSON.stringify(data));
    //             await env.NEWS_KV.put("last_updated", new Date().toISOString());
    //             console.log("Cron OK:", Object.entries(data).map(([k, v]) => `${k}:${v.length}`).join(" "));
    //             if (failed.length) console.log("Cron FAILED:", failed.join(", "));
    //         }).catch(e => console.error("Cron failed:", e.message))
    //     );
    // }
};
