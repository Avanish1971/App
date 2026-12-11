package com.geoattend.hrms;

import android.Manifest;
import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.content.pm.ServiceInfo;
import android.location.Location;
import android.location.LocationListener;
import android.location.LocationManager;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;
import android.os.SystemClock;
import androidx.core.app.ActivityCompat;
import androidx.core.app.NotificationCompat;

import org.json.JSONObject;

import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

public class LocationTrackingService extends Service {
    public static final String PREFS_NAME = "geoattend_native_tracking";
    private static final String CHANNEL_ID = "geoattend_live_tracking";
    private static final int NOTIF_ID = 9001;
    private static final long PING_INTERVAL_MS = 20000L; // har 20 second me ping

    private LocationManager locationManager;
    private Location lastKnownLocation;
    private Handler handler;
    private ExecutorService executor;
    private PowerManager.WakeLock wakeLock;

    private final LocationListener locationListener = new LocationListener() {
        @Override
        public void onLocationChanged(Location location) {
            if (location != null) {
                lastKnownLocation = location;
            }
        }
        @Override public void onStatusChanged(String provider, int status, Bundle extras) {}
        @Override public void onProviderEnabled(String provider) {}
        @Override public void onProviderDisabled(String provider) {}
    };

    private final Runnable pingRunnable = new Runnable() {
        @Override
        public void run() {
            sendLocationPing();
            if (handler != null) {
                handler.postDelayed(this, PING_INTERVAL_MS);
            }
        }
    };

    @Override
    public void onCreate() {
        super.onCreate();
        createNotificationChannel();
        Notification notification = buildNotification();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            startForeground(NOTIF_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION);
        } else {
            startForeground(NOTIF_ID, notification);
        }

        PowerManager pm = (PowerManager) getSystemService(Context.POWER_SERVICE);
        if (pm != null) {
            wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "GeoAttend::TrackingWakeLock");
            wakeLock.acquire();
        }

        executor = Executors.newSingleThreadExecutor();
        handler = new Handler(Looper.getMainLooper());
        locationManager = (LocationManager) getSystemService(Context.LOCATION_SERVICE);

        startLocationUpdates();
        scheduleWatchdogAlarm();
        handler.post(pingRunnable);
    }

    private void startLocationUpdates() {
        if (locationManager == null) return;
        boolean fine = ActivityCompat.checkSelfPermission(this, Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED;
        boolean coarse = ActivityCompat.checkSelfPermission(this, Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED;
        if (!fine && !coarse) return;

        try {
            if (fine && locationManager.isProviderEnabled(LocationManager.GPS_PROVIDER)) {
                locationManager.requestLocationUpdates(LocationManager.GPS_PROVIDER, 10000L, 0f, locationListener, Looper.getMainLooper());
                Location last = locationManager.getLastKnownLocation(LocationManager.GPS_PROVIDER);
                if (last != null) lastKnownLocation = last;
            }
            if (locationManager.isProviderEnabled(LocationManager.NETWORK_PROVIDER)) {
                locationManager.requestLocationUpdates(LocationManager.NETWORK_PROVIDER, 15000L, 0f, locationListener, Looper.getMainLooper());
                if (lastKnownLocation == null) {
                    lastKnownLocation = locationManager.getLastKnownLocation(LocationManager.NETWORK_PROVIDER);
                }
            }
        } catch (Exception ignored) {}
    }

    private void sendLocationPing() {
        SharedPreferences prefs = getSharedPreferences(PREFS_NAME, MODE_PRIVATE);
        boolean active = prefs.getBoolean("active", false);
        String employeeId = prefs.getString("employeeId", "");
        String token = prefs.getString("token", "");
        String baseUrl = prefs.getString("baseUrl", "https://jasmine-edition-panning.ngrok-free.dev");

        if (!active || employeeId.isEmpty() || token.isEmpty()) {
            stopSelf();
            return;
        }

        if (locationManager != null && lastKnownLocation == null) {
            try {
                if (ActivityCompat.checkSelfPermission(this, Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED) {
                    lastKnownLocation = locationManager.getLastKnownLocation(LocationManager.GPS_PROVIDER);
                }
                if (lastKnownLocation == null && ActivityCompat.checkSelfPermission(this, Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED) {
                    lastKnownLocation = locationManager.getLastKnownLocation(LocationManager.NETWORK_PROVIDER);
                }
            } catch (Exception ignored) {}
        }

        final Location loc = lastKnownLocation;
        if (loc == null) return;

        executor.execute(() -> {
            HttpURLConnection conn = null;
            try {
                URL url = new URL(baseUrl + "/api/attendance/" + employeeId + "/location-ping");
                conn = (HttpURLConnection) url.openConnection();
                conn.setRequestMethod("POST");
                conn.setConnectTimeout(10000);
                conn.setReadTimeout(10000);
                conn.setDoOutput(true);
                conn.setRequestProperty("Content-Type", "application/json");
                conn.setRequestProperty("Authorization", "Bearer " + token);
                conn.setRequestProperty("ngrok-skip-browser-warning", "true");

                boolean isMock = false;
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                    isMock = loc.isMock();
                } else {
                    isMock = loc.isFromMockProvider();
                }

                JSONObject payload = new JSONObject();
                payload.put("latitude", loc.getLatitude());
                payload.put("longitude", loc.getLongitude());
                payload.put("accuracy", loc.hasAccuracy() ? loc.getAccuracy() : 20);
                payload.put("isMock", isMock);
                payload.put("source", "NATIVE_BACKGROUND");

                byte[] bytes = payload.toString().getBytes(StandardCharsets.UTF_8);
                try (OutputStream os = conn.getOutputStream()) {
                    os.write(bytes);
                }
                conn.getResponseCode();
            } catch (Exception ignored) {
            } finally {
                if (conn != null) conn.disconnect();
            }
        });
    }

    private void scheduleWatchdogAlarm() {
        Intent intent = new Intent(this, TrackingRestartReceiver.class);
        intent.setAction("com.geoattend.hrms.WATCHDOG_RESTART");
        int flags = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M ? PendingIntent.FLAG_IMMUTABLE : 0);
        PendingIntent pi = PendingIntent.getBroadcast(this, 101, intent, flags);
        AlarmManager am = (AlarmManager) getSystemService(Context.ALARM_SERVICE);
        if (am != null) {
            am.setRepeating(AlarmManager.ELAPSED_REALTIME_WAKEUP, SystemClock.elapsedRealtime() + 30000L, 60000L, pi);
        }
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        startLocationUpdates();
        return START_STICKY;
    }

    @Override
    public void onTaskRemoved(Intent rootIntent) {
        SharedPreferences prefs = getSharedPreferences(PREFS_NAME, MODE_PRIVATE);
        if (prefs.getBoolean("active", false)) {
            Intent restartIntent = new Intent(getApplicationContext(), TrackingRestartReceiver.class);
            restartIntent.setAction("com.geoattend.hrms.WATCHDOG_RESTART");
            int flags = PendingIntent.FLAG_ONE_SHOT | (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M ? PendingIntent.FLAG_IMMUTABLE : 0);
            PendingIntent pi = PendingIntent.getBroadcast(getApplicationContext(), 102, restartIntent, flags);
            AlarmManager am = (AlarmManager) getSystemService(Context.ALARM_SERVICE);
            if (am != null) {
                am.set(AlarmManager.ELAPSED_REALTIME_WAKEUP, SystemClock.elapsedRealtime() + 3000L, pi);
            }
        }
        super.onTaskRemoved(rootIntent);
    }

    @Override
    public void onDestroy() {
        if (handler != null) handler.removeCallbacks(pingRunnable);
        if (locationManager != null) {
            try { locationManager.removeUpdates(locationListener); } catch (Exception ignored) {}
        }
        if (wakeLock != null && wakeLock.isHeld()) {
            try { wakeLock.release(); } catch (Exception ignored) {}
        }
        if (executor != null) executor.shutdownNow();

        SharedPreferences prefs = getSharedPreferences(PREFS_NAME, MODE_PRIVATE);
if (prefs.getBoolean("active", false)) {
Intent restartIntent = new Intent(getApplicationContext(), TrackingRestartReceiver.class);
restartIntent.setAction("com.geoattend.hrms.WATCHDOG_RESTART");
sendBroadcast(restartIntent);
}
super.onDestroy();
}
@Override
public IBinder onBind(Intent intent) {
return null;
}
private void createNotificationChannel() {
if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
NotificationChannel channel = new NotificationChannel(
CHANNEL_ID,
"GeoAttend Live Location",
NotificationManager.IMPORTANCE_LOW
);
channel.setDescription("Background attendance & location tracking");
NotificationManager manager = getSystemService(NotificationManager.class);
if (manager != null) manager.createNotificationChannel(channel);
}
}
private Notification buildNotification() {
Intent openIntent = new Intent(this, MainActivity.class);
int flags = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M ? PendingIntent.FLAG_IMMUTABLE : 0);
PendingIntent pendingIntent = PendingIntent.getActivity(this, 0, openIntent, flags);
return new NotificationCompat.Builder(this, CHANNEL_ID)
.setContentTitle("GeoAttend Live Tracking Active")
.setContentText("Location sync chalu hai (app band hone par bhi)")
.setSmallIcon(android.R.drawable.ic_menu_mylocation)
.setContentIntent(pendingIntent)
.setOngoing(true)
.setPriority(NotificationCompat.PRIORITY_LOW)
.build();
}
}