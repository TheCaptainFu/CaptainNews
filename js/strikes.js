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
export const athensDay = d => DAY_FMT.format(new Date(d));

const keyToDate = key => new Date(`${key}T12:00:00Z`);
const addDays = (key, n) => { const d = keyToDate(key); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const makeKey = (y, m, d) => `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
const validDay = (y, m, d) => { const x = new Date(Date.UTC(y, m - 1, d)); return x.getUTCMonth() === m - 1 && x.getUTCDate() === d; };

const WEEKDAY_FMT = new Intl.DateTimeFormat('el-GR', { timeZone: 'UTC', weekday: 'long' });
const WEEKDAY_SHORT_FMT = new Intl.DateTimeFormat('el-GR', { timeZone: 'UTC', weekday: 'short' });
const LONG_FMT = new Intl.DateTimeFormat('el-GR', { timeZone: 'UTC', day: 'numeric', month: 'long' });

const shortDay = key => { const [, m, d] = key.split('-'); return `${+d}/${+m}`; };
// "Πέμπτη 4/12"
export const strikesDayLabel = key => `${WEEKDAY_FMT.format(keyToDate(key))} ${shortDay(key)}`;
// "Πέμπτη 4 Δεκεμβρίου"
export const strikesLongDay = key => `${WEEKDAY_FMT.format(keyToDate(key))} ${LONG_FMT.format(keyToDate(key))}`;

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
export function readStrike(article) {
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
export function upcomingStrikes(articles, now = new Date()) {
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
export function strikesByDay(articles, now = new Date()) {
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

export function strikesSeo(articles, now = new Date()) {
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
export function strikesBoardHtml(articles, now = new Date(), variant = 'wide') {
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
