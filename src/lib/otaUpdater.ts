import { Capacitor } from '@capacitor/core';
import { CapacitorUpdater } from '@capgo/capacitor-updater';

const OTA_JSON_URL = 'https://jasmine-edition-panning.ngrok-free.dev/ota/update.json';
const APPLIED_VER_KEY = 'geoattend_ota_version';

export async function initOtaAutoUpdater() {
  if (!Capacitor.isNativePlatform()) return;
  try {
    await CapacitorUpdater.notifyAppReady();

    const res = await fetch(OTA_JSON_URL + '?t=' + Date.now(), {
      cache: 'no-store',
      headers: { 'ngrok-skip-browser-warning': 'true' },
    });
    if (!res.ok) return;
    const info = await res.json();
    const latestVer = String(info?.version || '').trim();
    const bundleUrl = String(info?.url || '').trim();
    if (!latestVer || !bundleUrl) return;

    const currentVer = localStorage.getItem(APPLIED_VER_KEY) || '';
    if (currentVer === latestVer) return;

    const downloaded = await CapacitorUpdater.download({
      url: bundleUrl + '?v=' + encodeURIComponent(latestVer),
      version: latestVer,
    });
    if (downloaded?.id) {
      localStorage.setItem(APPLIED_VER_KEY, latestVer);
      await CapacitorUpdater.set(downloaded);
    }
  } catch (err) {
    console.warn('OTA check skipped:', err);
  }
}