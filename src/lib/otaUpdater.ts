import { Capacitor } from '@capacitor/core';
import { Filesystem, Directory } from '@capacitor/filesystem';
import { CapacitorUpdater, BundleInfo } from '@capgo/capacitor-updater';
import { setDynamicApiUrl } from './api';

const PERMANENT_OTA_JSON = 'https://rajarshishahugramin.in/ota/update.json';
const APPLIED_VER_KEY = 'geoattend_ota_version';

let pendingBundle: BundleInfo | null = null;
let pendingVersion = '';

export async function checkOtaUpdatePopup(onUpdateReady: (version: string) => void) {
  if (!Capacitor.isNativePlatform()) return;
  try {
    await CapacitorUpdater.notifyAppReady();

    const res = await fetch(`${PERMANENT_OTA_JSON}?t=${Date.now()}`, { cache: 'no-store' });
    if (!res.ok) return;
    const info = await res.json();

    if (info?.apiUrl) {
      setDynamicApiUrl(String(info.apiUrl).trim());
    }

    const latestVer = String(info?.version || '').trim();
    const bundleUrl = String(info?.url || '').trim();
    if (!latestVer || !bundleUrl) return;

    const currentVer = localStorage.getItem(APPLIED_VER_KEY) || '';
    if (currentVer === latestVer) return;

    if (pendingBundle && pendingVersion === latestVer) {
      onUpdateReady(latestVer);
      return;
    }

    const zipRes = await fetch(`${bundleUrl}?v=${encodeURIComponent(latestVer)}`, { cache: 'no-store' });
    if (!zipRes.ok) return;
    const blob = await zipRes.blob();
    const base64Data = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onloadend = () => resolve(String(reader.result).split(',')[1] || '');
      reader.onerror = reject;
      reader.readAsDataURL(blob);
    });

    const saved = await Filesystem.writeFile({
      path: `ota_${latestVer}.zip`,
      data: base64Data,
      directory: Directory.Cache,
    });

    const downloaded = await CapacitorUpdater.download({
      url: saved.uri,
      version: latestVer,
    });
    if (downloaded?.id) {
      pendingBundle = downloaded;
      pendingVersion = latestVer;
      onUpdateReady(latestVer);
    }
  } catch (err) {
    console.warn('OTA check skipped:', err);
  }
}

export async function applyOtaUpdateNow() {
  if (pendingBundle?.id && pendingVersion) {
    localStorage.setItem(APPLIED_VER_KEY, pendingVersion);
    await CapacitorUpdater.set(pendingBundle);
  } else {
    window.location.reload();
  }
}

export async function initOtaAutoUpdater() {
  await checkOtaUpdatePopup(() => {});
}