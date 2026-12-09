// ─── Strike push notifications ────────────────────────────────────────────────
//
// Two ways in:
//   • initPushPrompt(): when the site runs as the installed app (home screen),
//     a small card asks once "θες ειδοποιήσεις για απεργίες;". Yes → subscribe.
//   • initStrikePush(): the on/off button in the /apergies board. This is where
//     people turn notifications off again (the card says so).
//
// Subscribing hands the endpoint to the Worker, which pushes when a new strike
// shows up in the feeds (worker.js → runAlerts / /push). The push carries no
// data: sw.js fetches the text from /push-latest when it arrives.
// On iPhone, web push only exists for sites added to the home screen (iOS 16.4+),
// so elsewhere in Safari the button simply stays hidden.

import { WORKER_URL, VAPID_PUBLIC_KEY } from './config.js?v=95';

const PROMPT_KEY = 'pushPromptAnswered';
const CHANGED = 'strike-push-changed';

const keyBytes = s => {
    const b = atob((s + '='.repeat((4 - s.length % 4) % 4)).replace(/-/g, '+').replace(/_/g, '/'));
    return Uint8Array.from(b, c => c.charCodeAt(0));
};

const pushSupported = () =>
    !!VAPID_PUBLIC_KEY && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

const isInstalledApp = () =>
    window.matchMedia?.('(display-mode: standalone)').matches || navigator.standalone === true;

async function tellWorker(path, endpoint) {
    const res = await fetch(`${WORKER_URL}${path}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ endpoint }),
    });
    return res.ok;
}

// Must run inside a click handler: iOS only shows the permission dialog on a user gesture.
// Returns the subscription, or null when the user refused permission.
async function subscribe(reg) {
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

export async function initStrikePush() {
    const btn = document.getElementById('strike-push-btn');
    if (!btn || !pushSupported()) return;

    const label = btn.querySelector('.push-label');
    const reg = await navigator.serviceWorker.ready;
    let sub = await reg.pushManager.getSubscription();

    const render = () => {
        label.textContent = sub ? 'Ειδοποιήσεις ενεργές · απενεργοποίηση' : 'Ειδοποίηση για νέες απεργίες';
        btn.setAttribute('aria-pressed', String(!!sub));
    };
    render();
    btn.hidden = false;

    // The prompt card may subscribe while this page is open.
    window.addEventListener(CHANGED, async () => {
        sub = await reg.pushManager.getSubscription();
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
                    label.textContent = 'Οι ειδοποιήσεις είναι μπλοκαρισμένες στον browser';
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
        <p class="text-zinc-400 text-xs mt-1">Μόνο όταν ανακοινώνεται νέα απεργία ή στάση εργασίας. Τις κλείνεις όποτε θες από τη σελίδα <a href="/apergies" class="underline hover:text-white">Απεργίες</a>.</p>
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
        localStorage.setItem(PROMPT_KEY, 'yes');
        try {
            if (await subscribe(reg)) {
                msg('Έτοιμο! Θα σε ειδοποιούμε για νέες απεργίες.');
            } else {
                msg('Οι ειδοποιήσεις μπλοκαρίστηκαν. Μπορείς να τις επιτρέψεις από τις ρυθμίσεις της συσκευής.');
            }
        } catch (err) {
            console.error('push:', err);
            msg('Κάτι πήγε στραβά. Δοκίμασε από τη σελίδα Απεργίες.');
        }
        setTimeout(close, 3500);
    });

    document.body.appendChild(card);
}
