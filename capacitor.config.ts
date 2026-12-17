import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.geoattend.hrms',
  appName: 'Attendance_app',
  webDir: 'dist',
  server: { androidScheme: 'https' },
  android: { allowMixedContent: true },
  plugins: {
    CapacitorUpdater: {
      autoUpdate: false,
      updateUrl: 'https://rajarshishahugramin.in/ota/update.json',
      statsUrl: '',
    },
  },
};

export default config;