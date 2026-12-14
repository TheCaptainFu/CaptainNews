// ─── Strike push notifications ────────────────────────────────────────────────
//
// Three ways in, all sharing one state (they listen for CHANGED):
//   • initPushBell(): the 🔔 in the header on every page. Yellow and filled =
//     notifications on, outline = off. Tapping opens a small panel to turn them
//     on/off. On an iPhone where the site isn't installed (no web push in plain
//     Safari) the panel explains "Προσθήκη στην οθόνη Αφετηρίας" instead.
//   • initPushPrompt(): when the site runs as the installed app (home screen),
//     a small card asks once "θες ειδοποιήσεις για απεργίες;". Yes → subscribe.
//   • initStrikePush(): the on/off button in the /apergies board.
//
// Subscribing hands the endpoint to the Worker, which pushes when a new strike
// shows up in the feeds (worker.js → runAlerts / /push). The push carries no
// data: sw.js fetches the text from /push-latest when it arrives.

import { WORKER_URL, VAPID_PUBLIC_KEY } from './config.js?v=97';

const PROMPT_KEY = 'pushPromptAnswered';
const CHANGED = 'strike-push-changed';

const keyBytes = s => {
    const b = atob((s + '='.repeat((4 - s.length % 4) % 4)).replace(/-/g, '+').replace(/_/g, '/'));
    return Uint8Array.from(b, c => c.charCodeAt(0));
};

const pushSupported = () =>
    !!VAPID_PUBLIC_KEY && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

export const isInstalledApp = () =>
    window.matchMedia?.('(display-mode: standalone)').matches || navigator.standalone === true;

// iPadOS reports itself as a Mac, hence the touch check.
export const isIOS = () =>
    /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

async function tellWorker(path, endpoint) {
    const res = await fetch(`${WORKER_URL}${path}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ endpoint }),
    });
    return res.ok;
}

// A subscription only counts while the permission is still granted
// (people can revoke it from the phone's settings and keep the stale subscription).
async function currentSub(reg) {
    const sub = await reg.pushManager.getSubscription();
    return sub && Notification.permission === 'granted' ? sub : null;
}

// Must run inside a click handler: iOS only shows the permission dialog on a user gesture.
// Returns the subscription, or null when the user refused permission.
async function subscribe(reg) {
    try { localStorage.setItem(PROMPT_KEY, 'yes'); } catch {}
    if (await Notification.requestPermission() !== 'granted') return null;
    const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(VAPID_PUBLIC_KEY) });
    if (!(await tellWorker('/subscribe', sub.endpoint))) {
        await sub.unsubscribe();
        throw new Error('worker refused the subscription');
    }
    window.dispatchEvent(new Event(CHANGED));
    return sub;
}

async function unsubscribe(sub) {
    await tellWorker('/unsubscribe', sub.endpoint).catch(() => {});
    await sub.unsubscribe();
    window.dispatchEvent(new Event(CHANGED));
}

// ─── /apergies board button ───

export async function initStrikePush() {
    const btn = document.getElementById('strike-push-btn');
    if (!btn || !pushSupported()) return;

    const label = btn.querySelector('.push-label');
    const subLine = btn.querySelector('.push-sub');
    const reg = await navigator.serviceWorker.ready;
    let sub = await currentSub(reg);

    const render = () => {
        label.textContent = sub ? 'Οι ειδοποιήσεις είναι ενεργές' : 'Ειδοποιήσεις για νέες απεργίες';
        if (subLine) subLine.textContent = sub
            ? 'Θα σε ειδοποιούμε για κάθε νέα απεργία · πάτα για απενεργοποίηση'
            : 'Μάθε πρώτος όταν ανακοινώνεται απεργία ή στάση εργασίας';
        btn.setAttribute('aria-pressed', String(!!sub));
    };
    render();
    btn.hidden = false;

    window.addEventListener(CHANGED, async () => {
        sub = await currentSub(reg);
        render();
    });

    btn.addEventListener('click', async () => {
        btn.disabled = true;
        try {
            if (sub) {
                await unsubscribe(sub);
                sub = null;
            } else {
                sub = await subscribe(reg);
                if (!sub) {
                    label.textContent = 'Οι ειδοποιήσεις είναι μπλοκαρισμένες';
                    if (subLine) subLine.textContent = 'Επίτρεψέ τες από τις ρυθμίσεις του browser ή του κινητού';
                    return;
                }
            }
            render();
        } catch (e) {
            console.error('push:', e);
            label.textContent = 'Κάτι πήγε στραβά, δοκίμασε ξανά';
        } finally {
            btn.disabled = false;
        }
    });
}

// ─── Header bell ───

const BTN_PRIMARY = 'w-full bg-[#3749bd] hover:bg-[#2c3a99] disabled:opacity-60 text-white text-sm font-condensed font-bold px-4 py-2.5 rounded-lg transition-colors cursor-pointer';
const BTN_SECONDARY = 'w-full bg-zinc-800 hover:bg-zinc-700 disabled:opacity-60 text-zinc-200 text-sm font-condensed font-bold px-4 py-2.5 rounded-lg transition-colors cursor-pointer';
export const SHARE_ICON = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" class="inline-block w-4 h-4 -mt-1 mx-0.5 text-[#0a84ff]" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-label="Κοινοποίηση"><path d="M12 3v12M8 7l4-4 4 4"/><path d="M6 11H5a1 1 0 0 0-1 1v8a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-8a1 1 0 0 0-1-1h-1"/></svg>';

function panelHtml(state) {
    const head = (title, text) =>
        `<p class="text-white font-condensed font-bold text-base">${title}</p>
         <p class="text-zinc-400 text-sm mt-1 leading-snug">${text}</p>`;
    switch (state) {
        case 'on':
            return head('🔔 Οι ειδοποιήσεις είναι ενεργές', 'Θα λαμβάνεις ειδοποίηση για κάθε νέα απεργία ή στάση εργασίας.')
                + `<button type="button" data-act="off" class="${BTN_SECONDARY} mt-3">Απενεργοποίηση</button>`;
        case 'off':
            return head('Θες ειδοποίηση για νέες απεργίες;', 'Μόνο όταν ανακοινώνεται νέα απεργία ή στάση εργασίας. Τις κλείνεις όποτε θες από εδώ.')
                + `<button type="button" data-act="on" class="${BTN_PRIMARY} mt-3">Ενεργοποίηση</button>`;
        case 'denied':
            return head('Οι ειδοποιήσεις είναι μπλοκαρισμένες',
                'Επίτρεψε τις ειδοποιήσεις για το captainnews.gr από τις ρυθμίσεις του browser ή του κινητού σου και πάτα ξανά το 🔔.');
        case 'ios-install':
            return head('Ειδοποιήσεις στο iPhone',
                'Στο iPhone οι ειδοποιήσεις λειτουργούν μόνο από την εφαρμογή CaptainNews. Χρειάζεται 1 λεπτό:')
                + `<ol class="list-decimal list-inside text-zinc-300 text-sm mt-3 space-y-1.5">
                     <li>Πάτα το κουμπί Κοινοποίηση ${SHARE_ICON} (στο Safari κάτω ή μέσα στο ⋯)</li>
                     <li>Επίλεξε <b class="text-white">«Προσθήκη στην οθόνη Αφετηρίας»</b></li>
                     <li>Άνοιξε το CaptainNews από το εικονίδιο και πάτα το 🔔</li>
                   </ol>
                   <p class="text-zinc-500 text-xs mt-2">Χρειάζεται iOS 16.4 ή νεότερο.</p>`;
        case 'ios-old':
            return head('Ειδοποιήσεις στο iPhone', 'Οι ειδοποιήσεις χρειάζονται iOS 16.4 ή νεότερο. Ενημέρωσε το iPhone σου και ξαναδοκίμασε.');
    }
    return '';
}

export async function initPushBell() {
    const bell = document.getElementById('push-bell');
    if (!bell) return;

    const supported = pushSupported();
    let mode;
    if (supported) mode = 'push';
    else if (isIOS()) mode = isInstalledApp() ? 'ios-old' : 'ios-install';
    else return; // browser without web push: no bell at all

    const pop = document.createElement('div');
    pop.id = 'push-pop';
    pop.setAttribute('role', 'dialog');
    pop.setAttribute('aria-label', 'Ειδοποιήσεις για απεργίες');
    pop.className = 'hidden fixed z-[80] bg-zinc-900 border border-zinc-700 rounded-xl shadow-2xl p-4';
    document.body.appendChild(pop);

    let reg = null;
    let sub = null;
    const state = () => {
        if (mode !== 'push') return mode;
        if (Notification.permission === 'denied') return 'denied';
        return sub ? 'on' : 'off';
    };

    const renderBell = () => {
        const on = state() === 'on';
        bell.setAttribute('aria-pressed', String(on));
        bell.title = on ? 'Ειδοποιήσεις απεργιών: ενεργές' : 'Ειδοποιήσεις απεργιών';
    };

    const message = (text, ok) => {
        let el = pop.querySelector('.push-pop-msg');
        if (!el) {
            el = document.createElement('p');
            el.setAttribute('role', 'status');
            pop.appendChild(el);
        }
        el.className = `push-pop-msg text-xs mt-2 ${ok ? 'text-green-400' : 'text-red-400'}`;
        el.textContent = text;
    };

    const renderPanel = () => {
        pop.innerHTML = panelHtml(state())
            + '<p class="text-zinc-500 text-[11px] mt-3"><a href="/policy" class="underline hover:text-white">Πολιτική απορρήτου</a></p>';
    };

    const place = () => {
        const r = bell.getBoundingClientRect();
        pop.style.top = `${Math.round(r.bottom + 8)}px`;
        if (window.innerWidth < 640) {
            pop.style.left = '12px';
            pop.style.right = '12px';
            pop.style.width = '';
        } else {
            pop.style.left = '';
            pop.style.right = `${Math.max(8, Math.round(window.innerWidth - r.right - 4))}px`;
            pop.style.width = '320px';
        }
    };

    const isOpen = () => !pop.classList.contains('hidden');
    const open = () => {
        renderPanel();
        place();
        pop.classList.remove('hidden');
        bell.setAttribute('aria-expanded', 'true');
        pop.querySelector('button')?.focus({ preventScroll: true });
    };
    const close = () => {
        pop.classList.add('hidden');
        bell.setAttribute('aria-expanded', 'false');
    };

    bell.addEventListener('click', e => {
        e.stopPropagation();
        isOpen() ? close() : open();
    });
    document.addEventListener('click', e => {
        if (isOpen() && !pop.contains(e.target)) close();
    });
    document.addEventListener('keydown', e => {
        if (e.key === 'Escape' && isOpen()) { close(); bell.focus(); }
    });
    window.addEventListener('resize', () => isOpen() && place());

    pop.addEventListener('click', async e => {
        const btn = e.target.closest('button[data-act]');
        if (!btn || !reg) return;
        btn.disabled = true;
        try {
            if (btn.dataset.act === 'on') {
                sub = await subscribe(reg);
                renderBell();
                renderPanel();
                if (sub) message('Έτοιμο! Θα σε ειδοποιούμε για νέες απεργίες.', true);
            } else if (sub) {
                await unsubscribe(sub);
                sub = null;
                renderBell();
                renderPanel();
                message('Οι ειδοποιήσεις απενεργοποιήθηκαν.', true);
            }
        } catch (err) {
            console.error('push:', err);
            btn.disabled = false;
            message('Κάτι πήγε στραβά, δοκίμασε ξανά.', false);
        }
    });

    renderBell();
    bell.hidden = false;

    if (mode === 'push') {
        reg = await navigator.serviceWorker.ready;
        sub = await currentSub(reg);
        renderBell();
        window.addEventListener(CHANGED, async () => {
            sub = await currentSub(reg);
            renderBell();
        });
    }
}

// ─── One-time card in the installed app ───

export async function initPushPrompt() {
    if (!pushSupported() || !isInstalledApp()) return;
    if (localStorage.getItem(PROMPT_KEY) || Notification.permission !== 'default') return;

    const reg = await navigator.serviceWorker.ready;
    if (await reg.pushManager.getSubscription()) return;

    const card = document.createElement('div');
    card.id = 'push-prompt';
    card.setAttribute('role', 'dialog');
    card.setAttribute('aria-label', 'Ειδοποιήσεις για απεργίες');
    card.className = 'fixed bottom-4 left-1/2 -translate-x-1/2 z-[70] w-[calc(100%-2rem)] max-w-[420px] bg-zinc-900 border border-zinc-700 rounded-xl shadow-2xl p-4';
    card.innerHTML = `
        <p class="text-white font-condensed font-bold text-sm">🔔 Θες ειδοποίηση για νέες απεργίες;</p>
        <p class="text-zinc-400 text-xs mt-1">Μόνο όταν ανακοινώνεται νέα απεργία ή στάση εργασίας. Τις κλείνεις όποτε θες από το 🔔 επάνω δεξιά.</p>
        <p class="push-prompt-msg hidden text-zinc-300 text-xs mt-2"></p>
        <div class="flex justify-end gap-2 mt-3">
            <button type="button" data-answer="no" class="text-zinc-400 hover:text-white text-xs font-condensed font-bold px-3 py-2 rounded-lg transition-colors cursor-pointer">Όχι, ευχαριστώ</button>
            <button type="button" data-answer="yes" class="bg-[#3749bd] hover:bg-[#2c3a99] text-white text-xs font-condensed font-bold px-3 py-2 rounded-lg transition-colors cursor-pointer">Ναι, ενεργοποίηση</button>
        </div>`;

    const close = () => card.remove();
    const msg = text => {
        const el = card.querySelector('.push-prompt-msg');
        el.textContent = text;
        el.classList.remove('hidden');
    };

    card.querySelector('[data-answer="no"]').addEventListener('click', () => {
        localStorage.setItem(PROMPT_KEY, 'no');
        close();
    });

    card.querySelector('[data-answer="yes"]').addEventListener('click', async e => {
        e.currentTarget.disabled = true;
        try {
            if (await subscribe(reg)) {
                msg('Έτοιμο! Θα σε ειδοποιούμε για νέες απεργίες.');
            } else {
                msg('Οι ειδοποιήσεις μπλοκαρίστηκαν. Μπορείς να τις επιτρέψεις από τις ρυθμίσεις της συσκευής.');
            }
        } catch (err) {
            console.error('push:', err);
            msg('Κάτι πήγε στραβά. Δοκίμασε από το 🔔 επάνω δεξιά.');
        }
        setTimeout(close, 3500);
    });

    document.body.appendChild(card);
}
