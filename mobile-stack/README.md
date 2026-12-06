# Mizan Health — Android (Ionic/Capacitor) & .NET Core Web API Blueprint

This directory contains the open-source mobile + .NET backend architecture deliverables corresponding to the live web application running in AI Studio.

## Architecture Overview
- **Mobile Frontend**: Angular 18 + Ionic 8 + Capacitor 6 (Android APK/AAB packaging, Capacitor Local Notifications & Camera/Barcode plugins, SQLite/Preferences offline queue)
- **Backend API**: ASP.NET Core 8 Web API + Entity Framework Core 8 (SQLite or SQL Server)
- **Authentication**: JWT Bearer tokens (`Microsoft.AspNetCore.Authentication.JwtBearer`) + BCrypt password hashing
- **Push Notifications**: Firebase Cloud Messaging (FCM HTTP v1) + Capacitor `@capacitor/local-notifications`

## Directory Layout
```
mobile-stack/
├── README.md
├── ANDROID_APK_BUILD_GUIDE.md
├── AUTO_ACTIVITY_ARCHITECTURE.md
├── backend/
│   ├── Program.cs
│   ├── appsettings.json
│   ├── Controllers/AuthController.cs
│   ├── Controllers/ActivitiesController.cs
│   ├── Data/AppDbContext.cs
│   ├── Migrations/20261206_RemoveGoogleIdFromUsers.cs
│   ├── Models/HealthEntities.cs
│   └── Services/FcmNotificationService.cs
├── frontend/
│   ├── capacitor.config.ts
│   └── src/
│       ├── environments/environment.ts
│       └── app/
│           ├── pages/login/
│           │   ├── login.page.html
│           │   └── login.page.ts
│           └── services/
│               ├── auth.service.ts
│               └── offline-sync.service.ts
└── database/
    └── seed_egyptian_foods.sql
```

## Setup Instructions

### 1. ASP.NET Core Web API + EF Core (SQLite)
```bash
dotnet new webapi -n MizanHealth.Api
cd MizanHealth.Api
dotnet add package Microsoft.EntityFrameworkCore.Sqlite
dotnet add package Microsoft.EntityFrameworkCore.Design
dotnet add package Microsoft.AspNetCore.Authentication.JwtBearer
dotnet add package BCrypt.Net-Next
dotnet add package FirebaseAdmin

# Configure JWT signing secret via user-secrets or environment variable (never hardcode)
dotnet user-secrets set "Jwt:Key" "<GENERATE_32_BYTE_RANDOM_KEY>"

# Create and apply EF Core migrations
dotnet ef migrations add InitialCreate
dotnet ef database update
dotnet run
```

### 2. Ionic Angular + Capacitor Android Build
```bash
npm install -g @ionic/cli
ionic start mizan-mobile tabs --type=angular --capacitor
cd mizan-mobile
npm install @capacitor/local-notifications @capacitor/camera @capacitor-community/barcode-scanner @ionic/storage-angular
ionic build
npx cap add android
npx cap sync android
npx cap open android
```
