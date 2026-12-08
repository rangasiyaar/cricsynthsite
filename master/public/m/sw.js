// CricSynthesis Console (phone app) service worker: shows phone alerts and opens the right screen when one is tapped.
// The push carries no data: it fetches the waiting alerts with this phone's own id and token (saved by the app in the
// "cs-push" cache when alerts were switched on). No page caching: the console always shows live data.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));

async function auth() {
  const r = await (await caches.open("cs-push")).match("/m/push-auth");
  return r ? r.json() : null;
}

self.addEventListener("push", (event) => {
  event.waitUntil((async () => {
    let alerts = [];
    try {
      const a = await auth();
      if (a) {
        const r = await fetch(`/api/push/pending?id=${encodeURIComponent(a.id)}&token=${encodeURIComponent(a.token)}`, { cache: "no-store" });
        if (r.ok) alerts = (await r.json()).alerts || [];
      }
    } catch { /* offline: fall through to the generic alert */ }
    if (!alerts.length) alerts = [{ title: "CricSynthesis Console", body: "Something new is waiting. Open the console to see it.", url: "#/", tag: "generic" }];
    for (const a of alerts.slice(-5)) {
      await self.registration.showNotification(a.title, {
        body: a.body, tag: a.tag, renotify: true, icon: "/m/icon-192.png", badge: "/m/badge-96.png",
        data: { url: a.url && a.url.startsWith("http") ? a.url : `/m/${a.url || "#/"}` },
      });
    }
  })());
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = new URL(event.notification.data?.url || "/m/", self.location.origin).href;
  event.waitUntil((async () => {
    if (!url.startsWith(self.location.origin)) return self.clients.openWindow(url);   // a GitHub run, say
    const wins = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    const w = wins.find((c) => c.url.startsWith(`${self.location.origin}/m/`));
    if (w) { await w.navigate(url).catch(() => {}); return w.focus(); }
    return self.clients.openWindow(url);
  })());
});
