import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.mizanhealth.tracker',
  appName: 'Mizan Health',
  webDir: 'www',
  plugins: {
    GoogleAuth: {
      scopes: ['profile', 'email'],
      serverClientId: '1037777324733-e6ftl46titjh4bl7ctrckqk6n4ill37m.apps.googleusercontent.com',
      forceCodeForRefreshToken: false,
    },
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
