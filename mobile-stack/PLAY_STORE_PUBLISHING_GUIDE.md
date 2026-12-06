# Google Play Store Publishing Guide (Free / No Billing)

This guide covers building the signed Android App Bundle (`.aab`), verifying zero billing dependencies, and completing Google Play Console declarations for **Mizan Health** (`com.mizanhealth.tracker`) as a **100% free** health & fitness tracker with **no in-app purchases**.

---

## 1. Verify Zero Billing Dependencies

Confirm none of the following exist in your local Ionic/Capacitor project:
- Uninstall any purchase/billing plugins if previously added locally:
  ```bash
  npm uninstall @ionic-native/in-app-purchase cordova-plugin-purchase cordova-plugin-inapppurchase @capacitor-community/in-app-purchases
  npx cap sync android
  ```
- Verify `android/app/build.gradle` has **no** `com.android.billingclient:billing` dependency (confirmed clean in `mobile-stack/android/app/build.gradle`).
- Verify `android/app/src/main/AndroidManifest.xml` has **no** `com.android.vending.BILLING` permission (confirmed clean).

---

## 2. Build & Sign the Release App Bundle (`.aab`)

Google Play requires a **signed `.aab`** (not `.apk`) for new app submissions.

1. Ensure `android/app/build.gradle` has:
   - `compileSdk 34` and `targetSdkVersion 34` (or `35` when Play Console policy updates)
   - `versionCode` incremented (`1` for first release, `+1` for each subsequent upload)
   - `signingConfigs.release` configured via `android/keystore.properties` or environment variables (`MIZAN_KEYSTORE_PATH`, `MIZAN_KEYSTORE_PASSWORD`, `MIZAN_KEY_ALIAS`, `MIZAN_KEY_PASSWORD`)
2. Update `frontend/src/environments/environment.prod.ts` with your production HTTPS `.NET 8` API URL.
3. Build & bundle:
   - **macOS / Linux:**
     ```bash
     ionic build --prod
     npx cap sync android
     cd android && ./gradlew bundleRelease
     ```
   - **Windows (PowerShell):**
     ```powershell
     ionic build --prod
     npx cap sync android
     cd android
     .\gradlew.bat bundleRelease
     ```
4. **Output `.aab` Path:**
   `android/app/build/outputs/bundle/release/app-release.aab`
5. **Verify Signature:**
   ```bash
   jarsigner -verify -verbose -certs android/app/build/outputs/bundle/release/app-release.aab
   ```

---

## 3. Google Play Console Setup Checklist

### A. Create App & Confirm "Free / No In-App Purchases"
- **App name:** `Mizan Health`
- **Default language:** English (add Arabic `ar` if localized later)
- **App or game:** App
- **Free or paid:** Select **Free** (once published as Free, it cannot be converted to Paid later)
- **In-app purchases:** Do **not** add any Play Billing products; confirm **No** when asked if the app sells digital goods/subscriptions. All core features (meal logging, activity tracking, grocery stock, reminders) remain completely free with no paywalls.

### B. App Content (Mandatory Before Testing/Review)
1. **Privacy Policy URL:** Host a public HTTPS Privacy Policy page (see Section 4 template below) and enter its URL.
2. **App Access:** Provide test email/password credentials (or clear sign-up instructions) so Play reviewers can test login, dashboard, and tracking.
3. **Ads:** Declare **No, my app does not contain ads**.
4. **Content Rating:** Complete IARC questionnaire (typically **Everyone**).
5. **Target Audience:** Set age group **18+** (or **13–17 & 18+**) to avoid Children's privacy/Families policy restrictions.
6. **Health Apps Declaration:**
   - Select **Activity and fitness** and **Nutrition and weight management**.
   - Confirm the app is a personal wellness/tracking tool and **not** a medical device providing diagnoses or treatment.
7. **Data Safety Form:**
   - **Data collected & sent over HTTPS (`Authorization: Bearer`):**
     - *Personal info:* Name, Email address (Account management & App functionality; encrypted in transit; NOT shared with third parties; NOT sold).
     - *Health & fitness:* Meals, weight logs, water intake, step counts, calories burned (App functionality; user-initiated sync).
     - *Location (Approximate/Precise):* Used strictly during active outdoor walking/running/cycling detection when permission is granted; NOT shared for advertising.
   - **Deletion mechanism:** Explain how users can request account & data deletion (in-app option or support email).
8. **Permissions Declarations (if prompted in App Content):**
   - **Background Location (`ACCESS_BACKGROUND_LOCATION`):** Explain automatic outdoor walk/run detection without manual start/stop, and ensure a prominent in-app disclosure appears before requesting it.
   - **Foreground Service (`health` | `location`):** Attach a short screen recording showing the persistent `"Tracking your activity..."` notification while walking.

### C. Store Listing & Testing Tracks
- **Store Listing Assets:**
  - App icon: `512 × 512 px` PNG (32-bit, max 1 MB)
  - Feature graphic: `1024 × 500 px` PNG/JPEG
  - Phone screenshots: at least 2–4 clean screenshots (`1080 × 1920` or `9:16`) showing Today Dashboard, Meal Plan, Activity Tracking, and Pantry.
  - Short description (max 80 chars) & Full description clearly stating the app is free with no ads or subscriptions.
- **Internal / Closed Testing -> Production:**
  1. Upload `app-release.aab` to **Internal testing** first (opt into **Play App Signing**).
  2. Verify install from the Play Store opt-in link on a physical phone.
  3. Promote to **Closed testing** (12+ testers for 14 days if required for personal Play Console accounts) or **Production**.
  4. Review **Publishing overview** and click **Send changes for review**.

---

## 4. Privacy Policy Template Clause (Health, Steps & Location)

Host this on your domain (e.g. `https://yourdomain.com/privacy-policy`) and link it in Play Console:

> **Information We Collect & How We Use It**
> Mizan Health collects account credentials (email address and display name), self-reported nutrition and body metrics (meal logs, calorie/macro targets, water intake, weight entries, and grocery inventory), and physical activity data (step counts, cadence, distance, and workout duration).
>
> **Location & Activity Sensors**
> When you enable automatic activity tracking and grant permission, Mizan Health accesses your device's hardware step counter (`ACTIVITY_RECOGNITION`) and precise GPS location (`ACCESS_FINE_LOCATION` / `ACCESS_BACKGROUND_LOCATION`) solely to detect walking, running, or cycling sessions and calculate distance and calories burned—even when the screen is off or the app is in the background via a visible foreground notification. Location readings are never used for advertising, profiling, or sold to third parties.
>
> **Storage, Security & Data Deletion**
> Activity and meal records are cached locally on your device for offline use and transmitted over encrypted HTTPS solely to your Mizan Health backend account. You may delete individual sessions in the app or request complete account and data deletion at any time by contacting `<SUPPORT_EMAIL>`.

---

## 5. Common Play Store Rejection Fixes

- **Missing / Incomplete Privacy Policy or Data Safety Mismatch:** Every permission in `AndroidManifest.xml` (`ACCESS_FINE_LOCATION`, `ACCESS_BACKGROUND_LOCATION`, `ACTIVITY_RECOGNITION`) and every synced field (email, weight, meals, steps) must be disclosed identically in both your Privacy Policy URL and Play Console Data Safety form.
- **Target API Level Policy:** Play Console rejects bundles below the active yearly threshold. `mobile-stack/android/app/build.gradle` already sets `compileSdk 34` and `targetSdkVersion 34`. If Play Console requests API 35+, update `compileSdk 35` and `targetSdkVersion 35` in `android/app/build.gradle`, test runtime permissions (`POST_NOTIFICATIONS`, foreground service types) on an Android 14/15 device, increment `versionCode`, and rebuild `./gradlew bundleRelease`.
- **Prominent Disclosure for Background Location:** Before calling the OS background location prompt, show an in-app explanation screen stating what data is collected and why.
- **Health Disclaimer:** Include clear wording in the Play Store description and Privacy Policy that nutrition/calorie estimates are informational only and not medical advice.
