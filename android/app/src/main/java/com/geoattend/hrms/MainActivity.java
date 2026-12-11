package com.geoattend.hrms;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(TrackingBridgePlugin.class);
        super.onCreate(savedInstanceState);
    }
}