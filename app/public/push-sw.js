/* Custom Web Push event handlers imported by Workbox SW */

self.addEventListener("push", (event) => {
  if (!event.data) {
    return;
  }
  let data = {};
  try {
    data = event.data.json();
  } catch {
    data = { title: "Corvo", body: event.data.text() };
  }

  const title = data.title || "Corvo";
  const tag = data.tag || "corvo";
  const options = {
    body: data.body || "",
    icon: "/pwa-192x192.png",
    badge: "/pwa-192x192.png",
    tag,
    renotify: data.renotify !== undefined ? Boolean(data.renotify) : true,
    data: { url: data.url || "/" },
  };

  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const targetUrl = (event.notification.data && event.notification.data.url) || "/";

  event.waitUntil(
    self.clients
      .matchAll({ type: "window", includeUncontrolled: true })
      .then((clientList) => {
        for (const client of clientList) {
          if ("focus" in client) {
            return client.focus();
          }
        }
        if (self.clients.openWindow) {
          return self.clients.openWindow(targetUrl);
        }
        return undefined;
      }),
  );
});
