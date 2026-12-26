import { supabase } from "@/integrations/supabase/client";

const env = import.meta.env;

export type BackgroundPushStatus =
  | "subscribed"
  | "unsupported"
  | "permission-denied"
  | "missing-key"
  | "no-session"
  | "failed";

/**
 * Must be called in direct response to a user click because the browser may
 * display a notification permission prompt.
 */
export async function subscribeToBackgroundPush(): Promise<BackgroundPushStatus> {
  if (
    typeof window === "undefined" ||
    !("Notification" in window) ||
    !("serviceWorker" in navigator) ||
    !("PushManager" in window)
  ) {
    return "unsupported";
  }

  let permission = Notification.permission;
  if (permission === "default") permission = await Notification.requestPermission();
  if (permission !== "granted") return "permission-denied";

  // Prefer the build-time public key, but fall back to the Worker runtime config.
  // The endpoint exposes only the public VAPID key, never the private key.
  let key = env["VITE_VAPID_PUBLIC_KEY"] as string | undefined;
  if (!key) {
    try {
      const config = await fetch("/api/push-config", { cache: "no-store" });
      if (config.ok) {
        const payload = (await config.json()) as { vapidPublicKey?: string | null };
        key = payload.vapidPublicKey ?? undefined;
      }
    } catch {
      // Show the normal missing-key state below when runtime configuration is unavailable.
    }
  }
  if (!key) return "missing-key";

  const {
    data: { session },
  } = await supabase.auth.getSession();
  if (!session) return "no-session";

  const applicationServerKey = urlBase64ToUint8Array(key) as BufferSource;
  const registration = await navigator.serviceWorker.register("/sw.js");
  await navigator.serviceWorker.ready;

  let subscription = await registration.pushManager.getSubscription();
  if (!subscription) {
    subscription = await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey,
    });
  }

  const response = await fetch("/api/push-subscription", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      Authorization: "Bearer " + session.access_token,
    },
    body: JSON.stringify({
      endpoint: subscription.endpoint,
      subscription: subscription.toJSON(),
      expiration_time: subscription.expirationTime
        ? new Date(subscription.expirationTime).toISOString()
        : null,
    }),
  });

  return response.ok ? "subscribed" : "failed";
}

/**
 * Detach this browser's push endpoint from the previous account on logout or
 * account switch. Local unsubscribe happens even if the server request fails.
 */
export async function unsubscribeBackgroundPush(accessToken: string): Promise<void> {
  if (typeof window === "undefined" || !("serviceWorker" in navigator)) return;

  let registration: ServiceWorkerRegistration | undefined;
  try {
    registration = await navigator.serviceWorker.getRegistration("/sw.js");
  } catch {
    return;
  }
  if (!registration) return;

  let subscription: PushSubscription | null = null;
  try {
    subscription = await registration.pushManager.getSubscription();
  } catch {
    return;
  }
  if (!subscription) return;

  const endpoint = subscription.endpoint;
  try {
    await fetch("/api/push-subscription", {
      method: "DELETE",
      headers: {
        "content-type": "application/json",
        Authorization: "Bearer " + accessToken,
      },
      body: JSON.stringify({ endpoint }),
      signal: AbortSignal.timeout(5000),
    });
  } catch {
    // The local endpoint must still be disabled when offline or the server
    // cleanup cannot be confirmed. A later 410 also removes any stale row.
  }

  try {
    await subscription.unsubscribe();
  } catch {
    // Keep logout independent of browser push implementation failures.
  }
}

function urlBase64ToUint8Array(input: string) {
  const padding = "=".repeat((4 - (input.length % 4)) % 4);
  const raw = atob((input + padding).replace(/-/g, "+").replace(/_/g, "/"));
  const output = new Uint8Array(raw.length);
  for (let index = 0; index < raw.length; index += 1) {
    output[index] = raw.charCodeAt(index);
  }
  return output;
}
