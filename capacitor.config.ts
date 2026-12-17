import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.geoattend.hrms',
  appName: 'Attendance_app',
  webDir: 'dist',
  server: { androidScheme: 'https' },
  android: { allowMixedContent: true },
  plugins: {
    CapacitorUpdater: {
      autoUpdate: true,
      updateUrl: 'https://mouth-merry-sponsors-democrats.trycloudflare.com/ota/update.json',
      statsUrl: '',
    },
  },
};

export default config;