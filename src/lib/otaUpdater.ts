import { Capacitor } from '@capacitor/core';
import { Filesystem, Directory } from '@capacitor/filesystem';
import { CapacitorUpdater } from '@capgo/capacitor-updater';

const OTA_JSON_URL = 'https://mouth-merry-sponsors-democrats.trycloudflare.com/ota/update.json';
const APPLIED_VER_KEY = 'geoattend_ota_version';

export async function initOtaAutoUpdater() {
  if (!Capacitor.isNativePlatform()) return;
  try {
    await CapacitorUpdater.notifyAppReady();

    const res = await fetch(OTA_JSON_URL + '?t=' + Date.now(), { cache: 'no-store' });
    if (!res.ok) return;
    const info = await res.json();
    const latestVer = String(info?.version || '').trim();
    const bundleUrl = String(info?.url || '').trim();
    if (!latestVer || !bundleUrl) return;

    const currentVer = localStorage.getItem(APPLIED_VER_KEY) || '';
    if (currentVer === latestVer) return;

    const zipRes = await fetch(bundleUrl + '?v=' + encodeURIComponent(latestVer), { cache: 'no-store' });
    if (!zipRes.ok) return;
    const blob = await zipRes.blob();
    const base64Data = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onloadend = () => resolve(String(reader.result).split(',')[1] || '');
      reader.onerror = reject;
      reader.readAsDataURL(blob);
    });

    const saved = await Filesystem.writeFile({
      path: 'ota_' + latestVer + '.zip',
      data: base64Data,
      directory: Directory.Cache,
    });

    const downloaded = await CapacitorUpdater.download({
      url: saved.uri,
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