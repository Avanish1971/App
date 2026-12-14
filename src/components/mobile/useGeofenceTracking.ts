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
const MIN_GAP_MS = 4000; // watcher aur heartbeat dono bhejte hain: 4 sec se kam gap par dobara nahi bhejte
const NO_FIX_AFTER_MS = 20000; // 20 sec location na mile to GPS off/unavailable
const FRESH_FIX_MS = 8000; // itni taaza fix mili ho to heartbeat naya GPS nahi mangta (battery + speed)
const WATCHER_STALE_MS = 20000; // watcher itni der chup rahe (jaise location band-chalu ke baad) to dobara chalu karo
const PING_TIMEOUT_MS = 12000; // server se jawab itni der me na aaye to us ping ko chhod ke aage badho

const withTimeout = <T,>(p: Promise<T>, ms: number): Promise<T> =>
  new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('timeout')), ms);
    p.then(
      (v) => {
        clearTimeout(t);
        resolve(v);
      },
      (e) => {
        clearTimeout(t);
        reject(e);
      }
    );
  });

export function useGeofenceTracking(employeeId: string | null, onRecord: (record: AttendanceRecord) => void) {
  const [position, setPosition] = useState<LivePosition | null>(null);
  const [status, setStatusState] = useState<LocationStatus>('idle');
  const statusRef = useRef<LocationStatus>('idle');
  const setStatus = (s: LocationStatus | ((prev: LocationStatus) => LocationStatus)) => {
    const next = typeof s === 'function' ? s(statusRef.current) : s;
    statusRef.current = next;
    setStatusState(next);
  };
  const lastSentAt = useRef(0);
  const lastFixAt = useRef(0);
  const lastWatcherFixAt = useRef(0);
  const latestPosRef = useRef<LivePosition | null>(null);
  const signalReportedRef = useRef(false);
  const onRecordRef = useRef(onRecord);
  onRecordRef.current = onRecord;

  useEffect(() => {
    if (!employeeId) return;
    let cancelled = false;
    let webWatchId: string | null = null;
    let bgWatcherId: string | null = null;
    let restarting = false;
    let hbBusy = false;
    let pingInFlight = false;
    let queuedPos: LivePosition | null = null;
    lastSentAt.current = 0;
    lastFixAt.current = Date.now();
    lastWatcherFixAt.current = Date.now();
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

    // Ek samay me sirf ek ping server ko. Server dheere jawab de to ping dher nahi lagte:
    // beech me jo naye fix aaye unme se sirf sabse taaza agli baar bheji jati hai.
    const pushToServer = (p: LivePosition, force = false) => {
      if (cancelled) return;
      const now = Date.now();
      if (!force && now - lastSentAt.current < MIN_GAP_MS) return;
      if (pingInFlight) {
        queuedPos = p;
        return;
      }
      lastSentAt.current = now;
      signalReportedRef.current = false;
      pingInFlight = true;
      withTimeout(sendLocationPingApi(employeeId, p), PING_TIMEOUT_MS)
        .then((res) => {
          if (res && res.record && !cancelled) onRecordRef.current(res.record);
        })
        .catch((e) => console.error('Location ping fail:', e))
        .finally(() => {
          pingInFlight = false;
          const q = queuedPos;
          queuedPos = null;
          if (q && !cancelled) pushToServer(q, true);
        });
    };

    const handleFix = (raw: LivePosition, forceSend = false) => {
      if (cancelled) return;
      const p = smooth(raw);
      // Location band thi aur ab wapas aayi? To turant server ko batao (signal "restored" ho jaye)
      const wasNotGranted = statusRef.current !== 'granted';
      lastFixAt.current = Date.now();
      latestPosRef.current = p;
      setStatus('granted');
      setPosition(p);
      pushToServer(p, forceSend || wasNotGranted);
    };

    const handleError = (code: string, message: string) => {
      if (cancelled) return;
      const msg = `${code} ${message}`.toLowerCase();
      if (msg.includes('services disabled') || msg.includes('not enabled') || msg.includes('disabled') || msg.includes('location services')) {
        setStatus('gpsoff');
        notifySignalLost('Employee ne phone ki location (GPS) band ki');
      } else if (msg.includes('not_authorized') || msg.includes('denied') || msg.includes('permission')) {
        setStatus('denied');
        notifySignalLost('Location permission band ki gayi');
      } else {
        setStatus('unavailable');
      }
    };

    const startNativeWatcher = async () => {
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
          lastWatcherFixAt.current = Date.now();
          handleFix({ latitude: loc.latitude, longitude: loc.longitude, accuracy: loc.accuracy });
        }
      );
      if (cancelled) BackgroundGeolocation.removeWatcher({ id });
      else bgWatcherId = id;
    };

    // Phone ki location band karke dobara chalu karne par kai phones me watcher chup ho jata hai. Use naya bana do.
    const restartNativeWatcher = async () => {
      if (restarting || cancelled) return;
      restarting = true;
      try {
        if (bgWatcherId !== null) {
          const old = bgWatcherId;
          bgWatcherId = null;
          await BackgroundGeolocation.removeWatcher({ id: old });
        }
        await startNativeWatcher();
        lastWatcherFixAt.current = Date.now();
      } catch {
        // agli baar phir koshish hogi
      } finally {
        restarting = false;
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
          .catch((e: unknown) => {
            const m = String((e as { message?: string })?.message || '');
            if (m) handleError('', m);
          });

        if (Capacitor.isNativePlatform()) {
          await startNativeWatcher();
        } else {
          const id = await Geolocation.watchPosition(
            { enableHighAccuracy: true, timeout: 10000, maximumAge: 3000 },
            (pos, err) => {
              if (err || !pos) {
                handleError('', String((err && (err as { message?: string }).message) || ''));
                return;
              }
              lastWatcherFixAt.current = Date.now();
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

    // Har 5 second me heartbeat: watcher se taaza fix aa rahi ho to wahi bhej do (naya GPS nahi mangte),
    // nahi to ek baar naya GPS maango. Ek samay me ek hi call (pehle ye overlap ho kar phone aur server dono ko dheema karti thi).
    const heartbeat = setInterval(async () => {
      if (cancelled || hbBusy) return;
      if (Date.now() - lastFixAt.current < FRESH_FIX_MS && latestPosRef.current && statusRef.current === 'granted') {
        pushToServer(latestPosRef.current, false);
        return;
      }
      hbBusy = true;
      try {
        const pos = await Geolocation.getCurrentPosition({ enableHighAccuracy: true, timeout: 6000, maximumAge: 4000 });
        if (pos && !cancelled) {
          // GPS wapas aa gaya par watcher chup hai => watcher dobara chalu karo
          if (Capacitor.isNativePlatform() && Date.now() - lastWatcherFixAt.current > WATCHER_STALE_MS) restartNativeWatcher();
          handleFix({ latitude: pos.coords.latitude, longitude: pos.coords.longitude, accuracy: pos.coords.accuracy });
          return;
        }
      } catch (e: unknown) {
        const errMsg = String((e as { message?: string })?.message || '').toLowerCase();
        if (errMsg.includes('disabled') || errMsg.includes('not enabled') || errMsg.includes('location services') || errMsg.includes('denied') || errMsg.includes('permission')) {
          handleError('', errMsg);
          return;
        }
      } finally {
        hbBusy = false;
      }

      if (Date.now() - lastFixAt.current > NO_FIX_AFTER_MS) {
        setStatus((s) => (s === 'granted' || s === 'requesting' ? 'unavailable' : s));
        notifySignalLost('Phone se location signal nahi mil raha');
      } else if (latestPosRef.current) {
        pushToServer(latestPosRef.current, false);
      }
    }, SEND_EVERY_MS);

    // App wapas khule / internet wapas aaye => turant naya fix aur ping (5 second intezaar nahi)
    const wake = () => {
      if (cancelled || (typeof document !== 'undefined' && document.visibilityState === 'hidden')) return;
      Geolocation.getCurrentPosition({ enableHighAccuracy: true, timeout: 8000, maximumAge: 2000 })
        .then((pos) => {
          if (pos && !cancelled) handleFix({ latitude: pos.coords.latitude, longitude: pos.coords.longitude, accuracy: pos.coords.accuracy }, true);
        })
        .catch(() => {});
    };
    document.addEventListener('visibilitychange', wake);
    window.addEventListener('online', wake);

    return () => {
      cancelled = true;
      clearInterval(heartbeat);
      document.removeEventListener('visibilitychange', wake);
      window.removeEventListener('online', wake);
      if (bgWatcherId !== null) BackgroundGeolocation.removeWatcher({ id: bgWatcherId });
      if (webWatchId !== null) Geolocation.clearWatch({ id: webWatchId });
    };
  }, [employeeId]);

  return { position, status };
}

export function openLocationSettings() {
  if (Capacitor.isNativePlatform()) BackgroundGeolocation.openSettings().catch(() => {});
}
