// ─── Imports ───────────────────────────────────────────────────────────────────

import { WORKER_URL, IS_LOCAL, categoryOrder } from './config.js?v=97';
import { buildSection, buildTopStory } from './templates.js?v=97';
import { strikesBoardHtml } from './strikes.js?v=97';
import { initStrikePush, initPushPrompt, initPushBell, isIOS, isInstalledApp, SHARE_ICON } from './push.js?v=97';
import { initSearch } from './search.js?v=97';
import { escapeHtml, safeUrl } from './utils.js?v=97';
import { dedupeNews } from './dedupe.js?v=97';
import { initScores } from './scores.js?v=97';

// ─── News loader ───────────────────────────────────────────────────────────────

// functions/_middleware.js embeds the news JSON into the page on the edge.
function readEmbeddedNews() {
    const el = document.getElementById('news-data');
    if (!el) return null;
    try {
        return JSON.parse(el.textContent);
    } catch {
        return null;
    }
}

async function fetchNews() {
    const url      = IS_LOCAL ? `/news.json?t=${Date.now()}` : WORKER_URL;
    const response = await fetch(url);
    if (!response.ok) throw new Error('Failed to load news');
    return response.json();
}

async function loadNews() {
    const mainWrapper = document.getElementById('main-content-wrapper');
    if (!mainWrapper) return;

    try {
        const data = dedupeNews(readEmbeddedNews() ?? await fetchNews(), categoryOrder);
        mainWrapper.innerHTML = '';

        const orderedKeys = [
            ...categoryOrder.filter(k => k in data),
            ...Object.keys(data).filter(k => !categoryOrder.includes(k)),
        ];

        for (const categoryKey of orderedKeys) {
            mainWrapper.appendChild(buildSection(categoryKey, data[categoryKey]));
        }

        const page = document.body.dataset.category;
        if (!page) {
            const top = buildTopStory(data);
            if (top) mainWrapper.prepend(top);
        }
        if (page === 'strikes') {
            const slot = document.getElementById('timeline-side-strikes');
            if (slot) slot.innerHTML = strikesBoardHtml(data.strikes || [], new Date(), 'side');
            else mainWrapper.insertAdjacentHTML('afterbegin', strikesBoardHtml(data.strikes || []));
            initStrikePush().catch(e => console.error('push:', e));
        }

        setupFilterLogic();
        populateTicker(data);
        initSearch(data);
        initScores();

    } catch (err) {
        console.error('loadNews error:', err);
        mainWrapper.innerHTML = `<div class="gg-container text-white text-center pt-10">Σφάλμα φόρτωσης.</div>`;
    }
}

// ─── Ticker ────────────────────────────────────────────────────────────────────

function populateTicker(data) {
    const ticker = document.getElementById('ticker-content');
    if (!ticker) return;

    let headlines = Object.values(data).flatMap(articles => articles.slice(0, 4));
    headlines.sort((a, b) => new Date(b.date) - new Date(a.date));
    headlines = headlines.slice(0, 24);

    const sep   = '<span class="text-zinc-700 mx-6 select-none">⚓</span>';
    const items = headlines.map(a =>
        `<a href="${escapeHtml(safeUrl(a.link))}" target="_blank" rel="noopener noreferrer"
            class="text-zinc-300 hover:text-[#f2d06f] text-[11px] font-condensed font-bold uppercase tracking-wide transition-colors cursor-pointer whitespace-nowrap">
            ${escapeHtml(a.title)}
         </a>`
    ).join(sep);

    ticker.innerHTML = items + sep + items;
}

// ─── Category filter ───────────────────────────────────────────────────────────

function setupFilterLogic() {
    const filterContainer = document.getElementById('category-filter');
    if (!filterContainer) return;

    const pills = filterContainer.querySelectorAll('.filter-pill');
    const mainWrapper = document.getElementById('main-content-wrapper');

    if (!mainWrapper || mainWrapper.style.display === 'none') return;

    function applyFilter(selected) {
        pills.forEach(p =>
            p.classList.toggle('active', p.getAttribute('data-category') === selected)
        );

        // «Μιλάμε όλοι» belongs to the full homepage, not to a single-category view
        document.getElementById('top-story')?.toggleAttribute('hidden', selected !== 'all');
        document.getElementById('strikes-board')?.toggleAttribute('hidden', !['all', 'strikes'].includes(selected));

        const allSections = document.querySelectorAll('.category-group');
        allSections.forEach(section => {
            const visible = selected === 'all' || section.getAttribute('data-category') === selected;
            section.style.display = visible ? 'block' : 'none';
            section.querySelector('.section-header')?.classList.toggle('mt-[20px]', visible);
        });

        const firstVisible = Array.from(allSections).find(s => s.style.display !== 'none');
        firstVisible?.querySelector('.section-header')?.classList.remove('mt-[20px]');

        window.scrollTo({ top: 0, behavior: 'smooth' });
    }

    // The pills are plain links to the category pages (same as the side menu), so
    // a category looks the same whichever way you get there, e.g. /apergies with
    // its strikes board. Here we only show the current page's section.
    applyFilter(document.body.dataset.category || 'all');
}

// ─── Sidebar ───────────────────────────────────────────────────────────────────

const burgerBtn    = document.getElementById('burger-btn');
const sidebarMenu  = document.getElementById('sidebar-menu');
const menuOverlay  = document.getElementById('menu-overlay');
const closeSidebar = document.getElementById('close-sidebar');

function openSidebar() {
    sidebarMenu?.classList.remove('translate-x-full');
    menuOverlay?.classList.remove('opacity-0', 'pointer-events-none');
    document.body.style.overflow = 'hidden';
}

function closeSidebarFn() {
    sidebarMenu?.classList.add('translate-x-full');
    menuOverlay?.classList.add('opacity-0', 'pointer-events-none');
    document.body.style.overflow = '';
}

burgerBtn?.addEventListener('click', e => { e.stopPropagation(); openSidebar(); });
closeSidebar?.addEventListener('click', closeSidebarFn);
menuOverlay?.addEventListener('click', closeSidebarFn);
document.addEventListener('keydown', e => { if (e.key === 'Escape') closeSidebarFn(); });

// ─── Header weather + clock ────────────────────────────────────────────────────
// Open-Meteo is free, keyless and CORS-enabled, so the browser calls it directly
// and it doesn't count against the Cloudflare Worker request limits.

(() => {
    const el = document.getElementById('header-info');
    if (!el) return;

    let temp = null;
    const clock = () => new Date().toLocaleTimeString('el-GR', {
        timeZone: 'Europe/Athens', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
    });
    const render = () => {
        el.textContent = temp === null ? clock() : `${temp}° ATH · ${clock()}`;
    };

    render();
    setInterval(render, 15000);

    fetch('https://api.open-meteo.com/v1/forecast?latitude=37.98&longitude=23.73&current=temperature_2m&timezone=Europe%2FAthens')
        .then(r => r.ok ? r.json() : Promise.reject(r.status))
        .then(d => { temp = Math.round(Number(d.current.temperature_2m)); render(); })
        .catch(e => console.error('header weather:', e));
})();

// ─── Ticker scroll hide/show ───────────────────────────────────────────────────

let lastScrollY = 0;
window.addEventListener('scroll', () => {
    const y = window.scrollY;
    if (y <= 10)               document.body.classList.remove('ticker-hidden');
    else if (y > lastScrollY + 5) document.body.classList.add('ticker-hidden');
    else if (y < lastScrollY - 5) document.body.classList.remove('ticker-hidden');
    lastScrollY = y;
}, { passive: true });

// ─── Global helpers (called from inline onclick in templates) ──────────────────

// The link comes from the button's data-link attribute, never from an inline
// JS string, so a quote in a feed URL can't break out of the onclick handler.
window.copyArticleLink = btn => {
    navigator.clipboard.writeText(btn.dataset.link || '').then(() => {
        const label = btn.querySelector('.copy-label');
        const icon  = btn.querySelector('.copy-icon');
        icon.innerHTML    = '<polyline points="20 6 9 17 4 12"></polyline>';
        label.textContent = 'COPIED!';
        const hoverColor = getComputedStyle(btn).getPropertyValue('--card-hover-color').trim();
        if (hoverColor) btn.style.setProperty('--card-link-color', hoverColor);
        setTimeout(() => {
            icon.innerHTML    = '<rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path>';
            label.textContent = 'COPY';
            btn.style.removeProperty('--card-link-color');
        }, 2000);
    });
};

// One card per click: card width + the flex gap between cards.
window.scrollCarousel = (categoryKey, dir) => {
    const track = document.getElementById(`carousel-${categoryKey}`);
    const card  = track?.firstElementChild;
    if (!card) return;
    const step = card.getBoundingClientRect().width + (parseFloat(getComputedStyle(track).columnGap) || 0);
    track.scrollBy({ left: dir * step, behavior: 'smooth' });
};

// "+N πηγές": small popover listing the other sources of a merged story.
// Built with DOM APIs from the button's data attribute (feed data, untrusted).
(() => {
    let pop = null;
    const close = () => { pop?.remove(); pop = null; };

    window.showSources = btn => {
        const wasOpenForThis = pop && pop.dataset.for === btn.dataset.sources;
        close();
        if (wasOpenForThis) return;

        let items = [];
        try { items = JSON.parse(btn.dataset.sources || '[]'); } catch { return; }

        pop = document.createElement('div');
        pop.dataset.for = btn.dataset.sources;
        pop.setAttribute('role', 'dialog');
        pop.className = 'fixed z-[90] w-[min(320px,calc(100vw-24px))] bg-zinc-900 text-white border border-zinc-700 rounded-[10px] shadow-2xl p-[10px]';

        const head = document.createElement('div');
        head.className = 'text-zinc-400 font-condensed font-bold text-[11px] uppercase tracking-widest px-[6px] pb-[6px]';
        head.textContent = 'Το ίδιο θέμα από';
        pop.appendChild(head);

        for (const it of items) {
            const a = document.createElement('a');
            a.href = safeUrl(it.link);
            a.target = '_blank';
            a.rel = 'noopener noreferrer';
            a.className = 'block px-[6px] py-[6px] rounded-[6px] hover:bg-zinc-800 transition-colors';
            const src = document.createElement('div');
            src.className = 'text-[#f2d06f] font-condensed font-bold text-[12px]';
            src.textContent = it.source;
            const title = document.createElement('div');
            title.className = 'text-[13px] leading-[17px] font-condensed line-clamp-2';
            title.textContent = it.title;
            a.append(src, title);
            pop.appendChild(a);
        }
        document.body.appendChild(pop);

        const r = btn.getBoundingClientRect();
        const left = Math.min(Math.max(12, r.left), window.innerWidth - pop.offsetWidth - 12);
        const below = r.bottom + 6 + pop.offsetHeight < window.innerHeight;
        pop.style.left = `${left}px`;
        pop.style.top  = `${below ? r.bottom + 6 : Math.max(12, r.top - pop.offsetHeight - 6)}px`;
    };

    document.addEventListener('click', e => {
        if (pop && !pop.contains(e.target) && !e.target.closest('.more-sources')) close();
    });
    document.addEventListener('keydown', e => { if (e.key === 'Escape') close(); });
    window.addEventListener('scroll', close, { passive: true });
    window.addEventListener('resize', close);
})();

window.loadAllArticles = categoryKey => {
    document.querySelectorAll(`.hidden-item-${categoryKey}`).forEach(el => el.classList.remove('hidden'));
    document.getElementById(`btn-${categoryKey}`)?.remove();
};

// ─── Install banner (PWA) ───────────────────────────────────────────────────────
// Android / desktop Chromium: beforeinstallprompt lets us show the real install dialog.
// iPhone/iPad: Apple offers no install API at all, so the same banner (and the menu
// button) open a sheet with the manual steps: Κοινοποίηση → Προσθήκη στην οθόνη Αφετηρίας.
// Already running as the installed app: nothing to offer, the menu button hides.
(() => {
    const banner    = document.getElementById('install-banner');
    const btn       = document.getElementById('install-btn');
    const dismiss   = document.getElementById('install-dismiss');
    const menuBtn   = document.getElementById('install-menu-btn');
    if ((!banner || !btn || !dismiss) && !menuBtn) return;

    const DISMISS_KEY  = 'installBannerDismissedAt';
    const DISMISS_DAYS = 14;

    function wasDismissedRecently() {
        try {
            const ts = Number(localStorage.getItem(DISMISS_KEY));
            return ts && (Date.now() - ts) < DISMISS_DAYS * 24 * 60 * 60 * 1000;
        } catch { return false; }
    }
    const rememberDismiss = () => { try { localStorage.setItem(DISMISS_KEY, String(Date.now())); } catch {} };

    if (isInstalledApp()) {
        menuBtn?.classList.add('hidden');
        return;
    }

    dismiss?.addEventListener('click', () => {
        banner.classList.add('hidden');
        rememberDismiss();
    });

    if (isIOS()) {
        const openSheet = () => {
            banner?.classList.add('hidden');
            rememberDismiss();
            showIosInstallSheet();
        };
        if (btn) btn.textContent = 'Πώς;';
        btn?.addEventListener('click', openSheet);
        menuBtn?.addEventListener('click', openSheet);
        if (banner && !wasDismissedRecently()) {
            const sub = banner.querySelector('p + p');
            if (sub) sub.textContent = 'Στην οθόνη σου, με ειδοποιήσεις για απεργίες';
            setTimeout(() => banner.classList.remove('hidden'), 4000);
        }
        return;
    }

    let deferredPrompt = null;

    async function triggerInstall() {
        banner?.classList.add('hidden');
        if (!deferredPrompt) return;
        deferredPrompt.prompt();
        await deferredPrompt.userChoice;
        deferredPrompt = null;
    }

    window.addEventListener('beforeinstallprompt', e => {
        e.preventDefault();
        deferredPrompt = e;
        if (banner && !wasDismissedRecently()) banner.classList.remove('hidden');
    });

    btn?.addEventListener('click', triggerInstall);
    menuBtn?.addEventListener('click', triggerInstall);

    window.addEventListener('appinstalled', () => banner?.classList.add('hidden'));
})();

function showIosInstallSheet() {
    document.getElementById('ios-install-sheet')?.remove();
    // Close the side menu if the sheet was opened from it.
    document.getElementById('close-sidebar')?.click();

    const step = (n, html) => `
        <li class="flex items-start gap-3">
            <span class="shrink-0 w-6 h-6 rounded-full bg-[#3749bd] text-white text-xs font-bold flex items-center justify-center">${n}</span>
            <span class="text-zinc-200 text-sm leading-snug pt-0.5">${html}</span>
        </li>`;

    const sheet = document.createElement('div');
    sheet.id = 'ios-install-sheet';
    sheet.className = 'fixed inset-0 z-[90] bg-black/60 backdrop-blur-sm flex items-end sm:items-center justify-center p-3';
    sheet.innerHTML = `
        <div role="dialog" aria-modal="true" aria-labelledby="ios-install-title" class="w-full max-w-[420px] bg-zinc-900 border border-zinc-700 rounded-2xl shadow-2xl p-5">
            <div class="flex items-center gap-3 mb-4">
                <img src="/icons/pwa.png?v=2" alt="" width="44" height="44" class="w-11 h-11 rounded-xl">
                <div>
                    <p id="ios-install-title" class="text-white font-condensed font-bold text-base">Βάλε το CaptainNews στο iPhone σου</p>
                    <p class="text-zinc-400 text-xs">Ανοίγει σαν εφαρμογή, με ειδοποιήσεις για απεργίες</p>
                </div>
            </div>
            <ol class="space-y-3">
                ${step(1, `Πάτα το κουμπί <b class="text-white">Κοινοποίηση</b> ${SHARE_ICON}<br><span class="text-zinc-500 text-xs">Στο Safari είναι κάτω (ή μέσα στο ⋯), στον Chrome πάνω δεξιά.</span>`)}
                ${step(2, `Κατέβα λίγο και πάτα <b class="text-white">«Προσθήκη στην οθόνη Αφετηρίας»</b>`)}
                ${step(3, `Πάτα <b class="text-white">«Προσθήκη»</b> και άνοιξε το CaptainNews από το νέο εικονίδιο`)}
            </ol>
            <button type="button" data-close class="mt-5 w-full bg-[#3749bd] hover:bg-[#2c3a99] text-white text-sm font-condensed font-bold py-2.5 rounded-lg transition-colors cursor-pointer">Κατάλαβα</button>
        </div>`;

    const close = () => {
        sheet.remove();
        document.removeEventListener('keydown', onKey);
    };
    const onKey = e => { if (e.key === 'Escape') close(); };
    sheet.addEventListener('click', e => {
        if (e.target === sheet || e.target.closest('[data-close]')) close();
    });
    document.addEventListener('keydown', onKey);
    document.body.appendChild(sheet);
    sheet.querySelector('[data-close]').focus({ preventScroll: true });
}

// ─── Init ──────────────────────────────────────────────────────────────────────

document.addEventListener('DOMContentLoaded', loadNews);
document.addEventListener('DOMContentLoaded', () => initPushBell().catch(e => console.error('push:', e)));

// Installed app only: ask once, a few seconds in, whether to get strike alerts.
window.addEventListener('load', () => setTimeout(() => initPushPrompt().catch(e => console.error('push:', e)), 3000));
