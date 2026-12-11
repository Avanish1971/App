import { Capacitor, registerPlugin } from '@capacitor/core';
import { BASE_URL } from './api';
import { getToken } from './auth';

interface TrackingBridgeInterface {
  startTracking(options: { employeeId: string; token: string; baseUrl: string }): Promise<{ started: boolean }>;
  stopTracking(): Promise<{ stopped: boolean }>;
}

const TrackingBridge = registerPlugin<TrackingBridgeInterface>('TrackingBridge');

export async function startNativeBackgroundTracking(employeeId: string) {
  if (!Capacitor.isNativePlatform()) return;
  const token = getToken('employee');
  if (!employeeId || !token) return;
  try {
    await TrackingBridge.startTracking({
      employeeId,
      token,
      baseUrl: BASE_URL,
    });
  } catch (e) {
    console.warn('Native tracking start skipped:', e);
  }
}

export async function stopNativeBackgroundTracking() {
  if (!Capacitor.isNativePlatform()) return;
  try {
    await TrackingBridge.stopTracking();
  } catch {}
}