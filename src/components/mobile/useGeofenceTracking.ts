import { useEffect, useRef, useState } from 'react';
import { Capacitor, registerPlugin } from '@capacitor/core';
import { Geolocation } from '@capacitor/geolocation';
import type { BackgroundGeolocationPlugin } from '@capacitor-community/background-geolocation';
import { AttendanceRecord } from '../../types';
import { BASE_URL, sendLocationPingApi } from '../../lib/api';
import { getToken } from '../../lib/auth';
import { createGpsSmoother } from './smoothGps';

const BackgroundGeolocation = registerPlugin<BackgroundGeolocationPlugin>('BackgroundGeolocation');

export interface LivePosition {
  latitude: number;
  longitude: number;
  accuracy: number;
}

export type LocationStatus = 'idle' | 'requesting' | 'granted' | 'denied' | 'gpsoff' | 'unavailable';

const SEND_EVERY_MS = 5000; // har 5 second me real-time location ping
const NO_FIX_AFTER_MS = 20000; // 20 sec location na mile to GPS off/unavailable

export function useGeofenceTracking(employeeId: string | null, onRecord: (record: AttendanceRecord) => void) {
  const [position, setPosition] = useState<LivePosition | null>(null);
  const [status, setStatus] = useState<LocationStatus>('idle');
  const lastSentAt = useRef(0);
  const lastFixAt = useRef(0);
  const latestPosRef = useRef<LivePosition | null>(null);
  const signalReportedRef = useRef(false);
  const onRecordRef = useRef(onRecord);
  onRecordRef.current = onRecord;

  useEffect(() => {
    if (!employeeId) return;
    let cancelled = false;
    let webWatchId: string | null = null;
    let bgWatcherId: string | null = null;
    lastSentAt.current = 0;
    lastFixAt.current = Date.now();
    latestPosRef.current = null;
    signalReportedRef.current = false;
    const smooth = createGpsSmoother();

    const notifySignalLost = (note: string) => {
      if (signalReportedRef.current) return;
      signalReportedRef.current = true;
      const tk = getToken('employee');
      fetch(`${BASE_URL}/api/attendance/${employeeId}/signal-lost`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'ngrok-skip-browser-warning': 'true',
          ...(tk ? { Authorization: `Bearer ${tk}` } : {}),
        },
        body: JSON.stringify({ note }),
      }).catch(() => {});
    };

    const pushToServer = (p: LivePosition, force = false) => {
      if (cancelled) return;
      const now = Date.now();
      if (!force && now - lastSentAt.current < SEND_EVERY_MS) return;
      lastSentAt.current = now;
      signalReportedRef.current = false;
      sendLocationPingApi(employeeId, p)
        .then((res) => {
          if (res && res.record) onRecordRef.current(res.record);
        })
        .catch((e) => console.error('Location ping fail:', e));
    };

    const handleFix = (raw: LivePosition, forceSend = false) => {
      if (cancelled) return;
      const p = smooth(raw);
      lastFixAt.current = Date.now();
      latestPosRef.current = p;
      setStatus('granted');
      setPosition(p);
      pushToServer(p, forceSend);
    };

    const handleError = (code: string, message: string) => {
      if (cancelled) return;
      const msg = `${code} ${message}`.toLowerCase();
      if (msg.includes('services disabled') || msg.includes('not enabled')) {
        setStatus('gpsoff');
        notifySignalLost('Employee ne phone ki location (GPS) band ki');
      } else if (msg.includes('not_authorized') || msg.includes('denied') || msg.includes('permission')) {
        setStatus('denied');
        notifySignalLost('Location permission band ki gayi');
      } else {
        setStatus('unavailable');
      }
    };

    async function start() {
      setStatus('requesting');
      try {
        // Pehla fix turant lein taaki app khulte hi 1 sec me server par ping jaye
        Geolocation.getCurrentPosition({ enableHighAccuracy: true, timeout: 8000, maximumAge: 3000 })
          .then((pos) => {
            if (pos && !cancelled) {
              handleFix({ latitude: pos.coords.latitude, longitude: pos.coords.longitude, accuracy: pos.coords.accuracy }, true);
            }
          })
          .catch(() => {});

        if (Capacitor.isNativePlatform()) {
          const id = await BackgroundGeolocation.addWatcher(
            {
              backgroundTitle: 'Attendance ke liye location chalu hai',
              backgroundMessage: 'Office ki attendance automatic lagane ke liye. Ise band mat karo.',
              requestPermissions: true,
              stale: false,
              distanceFilter: 0,
            },
            (loc, err) => {
              if (err || !loc) {
                handleError(String((err && err.code) || ''), String((err && err.message) || ''));
                return;
              }
              handleFix({ latitude: loc.latitude, longitude: loc.longitude, accuracy: loc.accuracy });
            }
          );
          if (cancelled) BackgroundGeolocation.removeWatcher({ id });
          else bgWatcherId = id;
        } else {
          const id = await Geolocation.watchPosition(
            { enableHighAccuracy: true, timeout: 10000, maximumAge: 3000 },
            (pos, err) => {
              if (err || !pos) {
                handleError('', String((err && (err as { message?: string }).message) || ''));
                return;
              }
              handleFix({ latitude: pos.coords.latitude, longitude: pos.coords.longitude, accuracy: pos.coords.accuracy });
            }
          );
          if (cancelled) Geolocation.clearWatch({ id });
          else webWatchId = id;
        }
      } catch {
        if (!cancelled) setStatus('unavailable');
      }
    }

    start();

    // Har 5 second me active heartbeat + fresh GPS fetch (chahe phone ek jagah rakha ho)
    const heartbeat = setInterval(async () => {
      if (cancelled) return;
      try {
        const pos = await Geolocation.getCurrentPosition({ enableHighAccuracy: true, timeout: 6000, maximumAge: 4000 });
        if (pos && !cancelled) {
          handleFix({ latitude: pos.coords.latitude, longitude: pos.coords.longitude, accuracy: pos.coords.accuracy }, true);
          return;
        }
      } catch (e: unknown) {
        const errMsg = String((e as { message?: string })?.message || '').toLowerCase();
        if (errMsg.includes('disabled') || errMsg.includes('denied')) {
          handleError('', errMsg);
          return;
        }
      }

      if (Date.now() - lastFixAt.current > NO_FIX_AFTER_MS) {
        setStatus((s) => (s === 'granted' || s === 'requesting' ? 'unavailable' : s));
        notifySignalLost('Phone se location signal nahi mil raha');
      } else if (latestPosRef.current) {
        pushToServer(latestPosRef.current, true);
      }
    }, SEND_EVERY_MS);

    return () => {
      cancelled = true;
      clearInterval(heartbeat);
      if (bgWatcherId !== null) BackgroundGeolocation.removeWatcher({ id: bgWatcherId });
      if (webWatchId !== null) Geolocation.clearWatch({ id: webWatchId });
    };
  }, [employeeId]);

  return { position, status };
}

export function openLocationSettings() {
  if (Capacitor.isNativePlatform()) BackgroundGeolocation.openSettings().catch(() => {});
}