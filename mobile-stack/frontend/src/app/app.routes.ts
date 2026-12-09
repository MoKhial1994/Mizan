import { Routes } from '@angular/router';

export const routes: Routes = [
  {
    path: 'login',
    loadComponent: () => import('./pages/login/login.page').then((m) => m.LoginPage),
  },
  {
    path: 'tabs',
    loadComponent: () => import('./pages/tabs/tabs.page').then((m) => m.TabsPage),
    children: [
      {
        path: 'today',
        loadComponent: () => import('./pages/today/today.page').then((m) => m.TodayPage),
      },
      {
        path: 'activity',
        loadComponent: () =>
          import('./pages/activity-dashboard/activity-dashboard.component').then(
            (m) => m.ActivityDashboardComponent
          ),
      },
      {
        path: 'groceries',
        loadComponent: () => import('./pages/groceries/groceries.page').then((m) => m.GroceriesPage),
      },
      {
        path: 'settings',
        loadComponent: () => import('./pages/settings/settings.page').then((m) => m.SettingsPage),
      },
      {
        path: '',
        redirectTo: 'today',
        pathMatch: 'full',
      },
    ],
  },
  {
    path: '',
    redirectTo: 'login',
    pathMatch: 'full',
  },
];
