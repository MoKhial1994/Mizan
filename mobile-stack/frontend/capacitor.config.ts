import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.mizanhealth.tracker',
  appName: 'Mizan Health',
  webDir: 'www',
  android: {
    path: '../android',
  },
  plugins: {
    CapacitorSQLite: {
      iosDatabaseLocation: 'Library/CapacitorDatabase',
      iosIsEncryption: false,
      androidIsEncryption: false,
    },
    LocalNotifications: {
      smallIcon: 'ic_stat_mizan',
      iconColor: '#0F766E',
    },
  },
};

export default config;
