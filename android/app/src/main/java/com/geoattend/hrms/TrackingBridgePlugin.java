package com.geoattend.hrms;

import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Build;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "TrackingBridge")
public class TrackingBridgePlugin extends Plugin {

    @PluginMethod
    public void startTracking(PluginCall call) {
        String employeeId = call.getString("employeeId", "");
        String token = call.getString("token", "");
        String baseUrl = call.getString("baseUrl", "https://jasmine-edition-panning.ngrok-free.dev");

        if (employeeId.isEmpty() || token.isEmpty()) {
            call.reject("employeeId and token required");
            return;
        }

        Context ctx = getContext();
        SharedPreferences prefs = ctx.getSharedPreferences(LocationTrackingService.PREFS_NAME, Context.MODE_PRIVATE);
        prefs.edit()
            .putBoolean("active", true)
            .putString("employeeId", employeeId)
            .putString("token", token)
            .putString("baseUrl", baseUrl)
            .apply();

        Intent serviceIntent = new Intent(ctx, LocationTrackingService.class);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            ctx.startForegroundService(serviceIntent);
        } else {
            ctx.startService(serviceIntent);
        }

        JSObject ret = new JSObject();
        ret.put("started", true);
        call.resolve(ret);
    }

    @PluginMethod
    public void stopTracking(PluginCall call) {
        Context ctx = getContext();
        SharedPreferences prefs = ctx.getSharedPreferences(LocationTrackingService.PREFS_NAME, Context.MODE_PRIVATE);
        prefs.edit().putBoolean("active", false).apply();

        Intent serviceIntent = new Intent(ctx, LocationTrackingService.class);
        ctx.stopService(serviceIntent);

        JSObject ret = new JSObject();
        ret.put("stopped", true);
        call.resolve(ret);
    }
}