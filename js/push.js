// ─── "🔔 Ειδοποίηση για νέες απεργίες" (button in the /apergies board) ─────────
//
// Subscribes the browser to web push and hands the endpoint to the Worker, which
// pushes when a new strike shows up in the feeds (worker.js → runAlerts / /push).
// The push carries no data: sw.js fetches the text from /push-latest when it arrives.
// On iPhone, web push only exists for sites added to the home screen (iOS 16.4+),
// so elsewhere in Safari the button simply stays hidden.

import { WORKER_URL, VAPID_PUBLIC_KEY } from './config.js?v=92';

const keyBytes = s => {
    const b = atob((s + '='.repeat((4 - s.length % 4) % 4)).replace(/-/g, '+').replace(/_/g, '/'));
    return Uint8Array.from(b, c => c.charCodeAt(0));
};

async function tellWorker(path, endpoint) {
    const res = await fetch(`${WORKER_URL}${path}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ endpoint }),
    });
    return res.ok;
}

export async function initStrikePush() {
    const btn = document.getElementById('strike-push-btn');
    if (!btn || !VAPID_PUBLIC_KEY) return;
    if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) return;

    const label = btn.querySelector('.push-label');
    const reg = await navigator.serviceWorker.ready;
    let sub = await reg.pushManager.getSubscription();

    const render = () => {
        label.textContent = sub ? 'Ειδοποιήσεις ενεργές · απενεργοποίηση' : 'Ειδοποίηση για νέες απεργίες';
        btn.setAttribute('aria-pressed', String(!!sub));
    };
    render();
    btn.hidden = false;

    btn.addEventListener('click', async () => {
        btn.disabled = true;
        try {
            if (sub) {
                await tellWorker('/unsubscribe', sub.endpoint).catch(() => {});
                await sub.unsubscribe();
                sub = null;
            } else {
                if (await Notification.requestPermission() !== 'granted') {
                    label.textContent = 'Οι ειδοποιήσεις είναι μπλοκαρισμένες στον browser';
                    return;
                }
                sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(VAPID_PUBLIC_KEY) });
                if (!(await tellWorker('/subscribe', sub.endpoint))) {
                    await sub.unsubscribe();
                    sub = null;
                    throw new Error('worker refused the subscription');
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
