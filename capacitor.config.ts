import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.geoattend.hrms',
  appName: 'Attendance_app',
  webDir: 'dist',
  server: {
    url: 'https://rajarshishahugramin.in',
    androidScheme: 'https',
    cleartext: true,
  },
  android: { allowMixedContent: true },
};

export default config;