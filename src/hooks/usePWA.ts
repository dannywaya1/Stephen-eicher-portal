import { useCallback, useEffect, useState } from 'react';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

let cachedDeferredPrompt: BeforeInstallPromptEvent | null = null;
const promptListeners = new Set<(ev: BeforeInstallPromptEvent | null) => void>();

if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e: Event) => {
    e.preventDefault();
    cachedDeferredPrompt = e as BeforeInstallPromptEvent;
    promptListeners.forEach((cb) => cb(cachedDeferredPrompt));
  });
  window.addEventListener('appinstalled', () => {
    cachedDeferredPrompt = null;
    promptListeners.forEach((cb) => cb(null));
  });
}

function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

export function useOnlineStatus() {
  const [isOnline, setIsOnline] = useState(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );

  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  return isOnline;
}

export function usePWAInstall() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(
    cachedDeferredPrompt
  );
  const [isInstalled, setIsInstalled] = useState(false);
  const [isIOS, setIsIOS] = useState(false);

  useEffect(() => {
    const checkStandalone = () => {
      const standalone =
        window.matchMedia('(display-mode: standalone)').matches ||
        (window.navigator as unknown as { standalone?: boolean }).standalone === true;
      setIsInstalled(standalone);
    };

    checkStandalone();
    const media = window.matchMedia('(display-mode: standalone)');
    const onMediaChange = () => checkStandalone();
    media.addEventListener?.('change', onMediaChange);

    const ua = window.navigator.userAgent.toLowerCase();
    setIsIOS(/iphone|ipad|ipod/.test(ua));

    const listener = (ev: BeforeInstallPromptEvent | null) => {
      setDeferredPrompt(ev);
      if (!ev) checkStandalone();
    };
    promptListeners.add(listener);

    const handleInstalled = () => {
      setIsInstalled(true);
      setDeferredPrompt(null);
    };
    window.addEventListener('appinstalled', handleInstalled);

    return () => {
      promptListeners.delete(listener);
      media.removeEventListener?.('change', onMediaChange);
      window.removeEventListener('appinstalled', handleInstalled);
    };
  }, []);

  const install = useCallback(async () => {
    const promptEv = deferredPrompt || cachedDeferredPrompt;
    if (!promptEv) return false;
    try {
      await promptEv.prompt();
      const { outcome } = await promptEv.userChoice;
      if (outcome === 'accepted') {
        cachedDeferredPrompt = null;
        setDeferredPrompt(null);
        setIsInstalled(true);
        return true;
      }
      return false;
    } catch {
      return false;
    }
  }, [deferredPrompt]);

  return {
    isInstallable: Boolean(deferredPrompt || cachedDeferredPrompt),
    isInstalled,
    isIOS,
    install,
  };
}

export function usePushNotifications(options?: {
  memberToken?: string | null;
  adminToken?: string | null;
  userEmail?: string;
}) {
  const [permission, setPermission] = useState<NotificationPermission>(
    typeof Notification !== 'undefined' ? Notification.permission : 'default'
  );
  const [isSubscribed, setIsSubscribed] = useState<boolean>(false);
  const [busy, setBusy] = useState(false);

  const isSupported =
    typeof window !== 'undefined' &&
    'Notification' in window &&
    'serviceWorker' in navigator;

  const syncSubscriptionState = useCallback(async () => {
    if (!isSupported) return;
    setPermission(Notification.permission);
    if (Notification.permission !== 'granted') {
      setIsSubscribed(false);
      return;
    }
    try {
      const reg = await navigator.serviceWorker.getRegistration();
      if (reg && 'pushManager' in reg) {
        const sub = await reg.pushManager.getSubscription();
        setIsSubscribed(Boolean(sub));
      } else {
        setIsSubscribed(localStorage.getItem('se_push_enabled') === '1');
      }
    } catch {
      setIsSubscribed(localStorage.getItem('se_push_enabled') === '1');
    }
  }, [isSupported]);

  useEffect(() => {
    void syncSubscriptionState();
  }, [syncSubscriptionState, options?.memberToken, options?.adminToken]);

  const authHeaders = useCallback((): Record<string, string> => {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (options?.adminToken) {
      headers.Authorization = `Bearer ${options.adminToken}`;
    } else if (options?.memberToken) {
      headers.Authorization = `Bearer ${options.memberToken}`;
    }
    return headers;
  }, [options?.adminToken, options?.memberToken]);

  const enablePush = useCallback(async (): Promise<{ ok: boolean; message: string }> => {
    if (!isSupported) {
      return { ok: false, message: 'Push alerts are not supported on this browser.' };
    }
    setBusy(true);
    try {
      const result = await Notification.requestPermission();
      setPermission(result);
      if (result !== 'granted') {
        setIsSubscribed(false);
        return {
          ok: false,
          message: 'Please allow notifications in your browser settings to receive updates.',
        };
      }

      const reg = await navigator.serviceWorker.ready;
      let subscribedEndpoint = '';

      if (reg && 'pushManager' in reg) {
        let subscription = await reg.pushManager.getSubscription();
        if (!subscription) {
          const keyRes = await fetch('/api/push/vapid-key');
          const keyData = (await keyRes.json().catch(() => ({}))) as { publicKey?: string };
          if (keyData.publicKey) {
            const appKey = urlBase64ToUint8Array(keyData.publicKey);
            subscription = await reg.pushManager.subscribe({
              userVisibleOnly: true,
              applicationServerKey: appKey.buffer as ArrayBuffer,
            });
          }
        }
        if (subscription) {
          subscribedEndpoint = subscription.endpoint;
          await fetch('/api/push/subscribe', {
            method: 'POST',
            headers: authHeaders(),
            body: JSON.stringify({
              subscription: subscription.toJSON(),
              email: options?.userEmail || '',
              role: options?.adminToken ? 'admin' : 'member',
            }),
          }).catch(() => {});
        }
      }

      localStorage.setItem('se_push_enabled', '1');
      setIsSubscribed(true);

      if (reg?.showNotification) {
        await reg
          .showNotification('Stephan Eicher Circle', {
            body: 'Push alerts are now active for passes, approvals, and Wallet updates.',
            icon: '/pwa-192x192.png',
            badge: '/pwa-192x192.png',
            tag: 'se-push-activated',
          })
          .catch(() => {});
      }

      return {
        ok: true,
        message: subscribedEndpoint
          ? 'Push alerts activated on this device.'
          : 'Browser notifications enabled.',
      };
    } catch {
      return {
        ok: false,
        message: 'Could not activate push alerts right now. Please try again.',
      };
    } finally {
      setBusy(false);
    }
  }, [authHeaders, isSupported, options?.adminToken, options?.userEmail]);

  const disablePush = useCallback(async (): Promise<{ ok: boolean; message: string }> => {
    setBusy(true);
    try {
      const reg = await navigator.serviceWorker.getRegistration();
      const sub = reg && 'pushManager' in reg ? await reg.pushManager.getSubscription() : null;
      if (sub) {
        const endpoint = sub.endpoint;
        await sub.unsubscribe().catch(() => {});
        await fetch('/api/push/unsubscribe', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ endpoint }),
        }).catch(() => {});
      }
      localStorage.removeItem('se_push_enabled');
      setIsSubscribed(false);
      return { ok: true, message: 'Push alerts paused on this device.' };
    } catch {
      return { ok: false, message: 'Could not pause push alerts.' };
    } finally {
      setBusy(false);
    }
  }, []);

  const sendTestAlert = useCallback(async (): Promise<{ ok: boolean; message: string }> => {
    setBusy(true);
    try {
      const res = await fetch('/api/push/test', {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify({ email: options?.userEmail || '' }),
      });
      if (res.ok) {
        return { ok: true, message: 'Test alert sent to your subscribed devices.' };
      }
      const reg = await navigator.serviceWorker.ready;
      if (reg?.showNotification && Notification.permission === 'granted') {
        await reg.showNotification('Stephan Eicher Circle', {
          body: 'Live alert check — your notifications are working properly.',
          icon: '/pwa-192x192.png',
          badge: '/pwa-192x192.png',
        });
        return { ok: true, message: 'Local alert notification displayed.' };
      }
      return { ok: false, message: 'Enable notifications first to receive a test alert.' };
    } catch {
      return { ok: false, message: 'Unable to reach notification service while offline.' };
    } finally {
      setBusy(false);
    }
  }, [authHeaders, options?.userEmail]);

  return {
    isSupported,
    permission,
    isSubscribed,
    busy,
    enablePush,
    disablePush,
    sendTestAlert,
  };
}
