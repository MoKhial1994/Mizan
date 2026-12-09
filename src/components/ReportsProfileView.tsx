import React, { useMemo, useRef, useState } from 'react';
import {
  Activity,
  Bell,
  Cloud,
  Download,
  FileCode2,
  HardDrive,
  HeartPulse,
  Loader2,
  LogOut,
  Package,
  Scale,
  Smartphone,
  TrendingDown,
  Upload,
} from 'lucide-react';
import {
  ActivityLog,
  MealLog,
  Reminder,
  UserProfile,
  WeightLog,
} from '../types';
import { PWAInstallButton } from './PWAInstallButton';

interface ReportsProfileViewProps {
  selectedDate: string;
  profile: UserProfile;
  meals: MealLog[];
  activities: ActivityLog[];
  weights: WeightLog[];
  reminders: Reminder[];
  isAuthenticated: boolean;
  authToken: string | null;
  pendingSyncCount: number;
  isSyncing: boolean;
  onLogWeight: (date: string, weightKg: number, notes: string) => void;
  onSaveProfile: (nextProfile: UserProfile) => void;
  onSaveReminders: (nextReminders: Reminder[]) => void;
  onSyncNow: () => void;
  onOpenAuthModal: () => void;
  onLogout: () => void;
  onSendTestNotification: (title: string, body: string) => void;
  onExportBackup?: () => string;
  onImportBackup?: (rawJson: string) => void;
}

const MEDICAL_OPTIONS = [
  'Diabetes / Prediabetes',
  'Hypertension (High Blood Pressure)',
  'Kidney Disease / Renal Caution',
  'Fatty Liver (MASLD)',
  'Sleep Apnea',
  'Joint / Back / Shoulder Pain',
];

export const ReportsProfileView: React.FC<ReportsProfileViewProps> = ({
  selectedDate,
  profile,
  meals,
  activities,
  weights,
  reminders,
  isAuthenticated,
  authToken,
  pendingSyncCount,
  isSyncing,
  onLogWeight,
  onSaveProfile,
  onSaveReminders,
  onSyncNow,
  onOpenAuthModal,
  onLogout,
  onSendTestNotification,
  onExportBackup,
  onImportBackup,
}) => {
  const [reportWindow, setReportWindow] = useState<'7d' | '30d'>('7d');
  const [newWeight, setNewWeight] = useState(profile.current_weight_kg);
  const [weightNote, setWeightNote] = useState('');
  const [draftProfile, setDraftProfile] = useState<UserProfile>(profile);
  const [draftReminders, setDraftReminders] = useState<Reminder[]>(reminders);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const [backupNotice, setBackupNotice] = useState<{ ok: boolean; text: string } | null>(null);
  const backupFileInputRef = useRef<HTMLInputElement | null>(null);
  const [showBlueprint, setShowBlueprint] = useState(false);
  const [apkBuilding, setApkBuilding] = useState(false);
  const [apkStatus, setApkStatus] = useState<{ kind: 'info' | 'error' | 'kit' | 'permission'; text: string } | null>(null);
  const [cachedApkUri, setCachedApkUri] = useState<string | null>(null);
  const [readyApkInfo, setReadyApkInfo] = useState<{ available: boolean; sizeBytes: number } | null>(null);

  const checkReadyApkStatus = React.useCallback(async () => {
    try {
      const r = await fetch('/api/build/apk-status');
      const d = (r.ok ? await r.json() : { available: false, sizeBytes: 0 }) as {
        available?: boolean;
        sizeBytes?: number;
      };
      setReadyApkInfo({ available: Boolean(d.available), sizeBytes: Number(d.sizeBytes) || 0 });
    } catch {
      setReadyApkInfo({ available: false, sizeBytes: 0 });
    }
  }, []);

  React.useEffect(() => {
    void checkReadyApkStatus();
  }, [checkReadyApkStatus]);

  // Sync draft when profile/reminders update externally
  React.useEffect(() => {
    setDraftProfile(profile);
    setNewWeight(profile.current_weight_kg);
  }, [profile]);

  React.useEffect(() => {
    setDraftReminders(reminders);
  }, [reminders]);

  const bmi = useMemo(() => {
    const m = profile.height_cm / 100;
    return m > 0 ? Number((profile.current_weight_kg / (m * m)).toFixed(1)) : 0;
  }, [profile.current_weight_kg, profile.height_cm]);

  const kgLost = Number((profile.start_weight_kg - profile.current_weight_kg).toFixed(1));
  const kgRemaining = Number(Math.max(0, profile.current_weight_kg - profile.target_weight_kg).toFixed(1));

  // Build daily intake series for 7d or 30d
  const summarySeries = useMemo(() => {
    const days = reportWindow === '7d' ? 7 : 30;
    const anchor = new Date(`${selectedDate}T12:00:00`);
    const rows: { date: string; label: string; calories: number; protein: number; activityMin: number }[] = [];

    for (let i = days - 1; i >= 0; i--) {
      const d = new Date(anchor);
      d.setDate(anchor.getDate() - i);
      const iso = d.toISOString().slice(0, 10);
      const dayMeals = meals.filter((m) => m.date === iso);
      const dayActs = activities.filter((a) => a.date === iso);
      rows.push({
        date: iso,
        label: days === 7 ? d.toLocaleDateString('en-US', { weekday: 'short' }) : iso.slice(5),
        calories: Math.round(dayMeals.reduce((s, m) => s + m.calories, 0)),
        protein: Math.round(dayMeals.reduce((s, m) => s + m.protein_g, 0)),
        activityMin: dayActs.reduce((s, a) => s + a.duration_min, 0),
      });
    }
    return rows;
  }, [meals, activities, selectedDate, reportWindow]);

  const loggedDays = summarySeries.filter((r) => r.calories > 0);
  const avgCalories = loggedDays.length
    ? Math.round(loggedDays.reduce((s, r) => s + r.calories, 0) / loggedDays.length)
    : 0;
  const avgProtein = loggedDays.length
    ? Math.round(loggedDays.reduce((s, r) => s + r.protein, 0) / loggedDays.length)
    : 0;
  const totalActivityMin = summarySeries.reduce((s, r) => s + r.activityMin, 0);

  // Plateau check across recent weigh-ins
  const plateauAssessment = useMemo(() => {
    if (weights.length < 2) {
      return {
        status: 'Baseline phase',
        message:
          'Log morning weigh-ins twice per week after using the bathroom. After 14 days of data, Mizan automatically checks for plateaus.',
      };
    }
    const sorted = [...weights].sort((a, b) => a.date.localeCompare(b.date));
    const latest = sorted[sorted.length - 1];
    const earliest = sorted[0];
    const daysSpan = Math.max(
      1,
      Math.round((new Date(latest.date).getTime() - new Date(earliest.date).getTime()) / 86400000)
    );
    const delta = Number((latest.weight_kg - earliest.weight_kg).toFixed(1));
    if (daysSpan >= 14 && delta > -0.2) {
      return {
        status: 'Possible 14-day plateau detected',
        message:
          'Before cutting calories aggressively, confirm cooking oil (5g tsp) and bread weights with a kitchen scale for 7 days. If scale stays flat, reduce daily target by 100 kcal (to 2,100 kcal via carbs) or add +1,500 daily steps.',
      };
    }
    return {
      status: 'On track',
      message: `Weight change of ${delta > 0 ? `+${delta}` : delta} kg over ${daysSpan} day(s). Keep protein near ${profile.daily_protein_g}g/day and prioritize 7–8h sleep.`,
    };
  }, [weights, profile.daily_protein_g]);

  const toggleCondition = (cond: string) => {
    const exists = draftProfile.medical_conditions.includes(cond);
    const next = exists
      ? draftProfile.medical_conditions.filter((c) => c !== cond)
      : [...draftProfile.medical_conditions, cond];
    setDraftProfile({ ...draftProfile, medical_conditions: next });
  };

  const handleSaveSettings = (e: React.FormEvent) => {
    e.preventDefault();
    onSaveProfile(draftProfile);
    setSavedNotice('Health profile & daily targets saved.');
    setTimeout(() => setSavedNotice(null), 2500);
  };

  const handleReminderToggle = (type: Reminder['type']) => {
    const updated = draftReminders.map((r) => (r.type === type ? { ...r, enabled: !r.enabled } : r));
    setDraftReminders(updated);
    onSaveReminders(updated);
  };

  const handleReminderTime = (type: Reminder['type'], time: string) => {
    const updated = draftReminders.map((r) => (r.type === type ? { ...r, time_hhmm: time } : r));
    setDraftReminders(updated);
    onSaveReminders(updated);
  };

  const requestPushPermission = async () => {
    if (!('Notification' in window)) {
      onSendTestNotification('Daily Routine Active', 'In-app routine alerts are enabled for your session.');
      return;
    }
    const perm = await Notification.requestPermission();
    if (perm === 'granted') {
      onSendTestNotification(
        'Mizan Routine Reminders Enabled',
        'Meal, hydration, low-impact walk, and grocery restock alerts are now active.'
      );
    } else {
      onSendTestNotification(
        'In-App Reminders Active',
        'Browser notifications were declined; alerts will appear inside the app.'
      );
    }
  };

  const triggerDailySummaryAlert = () => {
    const todayMeals = meals.filter((m) => m.date === selectedDate);
    const eaten = Math.round(todayMeals.reduce((s, m) => s + m.calories, 0));
    const burned = activities
      .filter((a) => a.date === selectedDate)
      .reduce((s, a) => s + a.calories_burned, 0);
    const pro = Math.round(todayMeals.reduce((s, m) => s + m.protein_g, 0));
    onSendTestNotification(
      `Daily Summary (${selectedDate})`,
      `Consumed ${eaten} / ${profile.daily_calories} kcal · Protein ${pro}/${profile.daily_protein_g}g · Burned ${burned} kcal.`
    );
  };

  const triggerBlobDownload = (blob: Blob, filename: string) => {
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

  const blobToBase64 = (blob: Blob): Promise<string> =>
    new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error('Failed to read downloaded APK file.'));
      reader.onloadend = () => {
        const result = typeof reader.result === 'string' ? reader.result : '';
        const commaIdx = result.indexOf(',');
        if (commaIdx === -1) {
          reject(new Error('Invalid APK Base64 encoding.'));
          return;
        }
        resolve(result.slice(commaIdx + 1));
      };
      reader.readAsDataURL(blob);
    });

  const openCapacitorApkUri = async (uri: string): Promise<boolean> => {
    const cap = (window as unknown as {
      Capacitor?: {
        Plugins?: {
          FileOpener?: {
            open: (opts: { filePath: string; contentType: string; openWithDefault?: boolean }) => Promise<void>;
          };
        };
      };
    }).Capacitor;
    const fileOpener = cap?.Plugins?.FileOpener;
    if (!fileOpener) return false;

    try {
      await fileOpener.open({
        filePath: uri,
        contentType: 'application/vnd.android.package-archive',
        openWithDefault: true,
      });
      setApkStatus({
        kind: 'info',
        text: 'Android package installer opened. Tap Install to finish.',
      });
      return true;
    } catch (err) {
      const msg = String((err as { message?: string })?.message ?? err ?? '').toLowerCase();
      if (msg.includes('permission') || msg.includes('unknown') || msg.includes('install_packages') || msg.includes('security')) {
        setApkStatus({
          kind: 'permission',
          text: 'On Android 8+, approve "Install unknown apps" for Mizan Health in Settings, then tap Retry Install.',
        });
        return true;
      }
      throw err;
    }
  };

  const installApkViaCapacitorIfNative = async (blob: Blob): Promise<boolean> => {
    const cap = (window as unknown as {
      Capacitor?: {
        isNativePlatform?: () => boolean;
        getPlatform?: () => string;
        Plugins?: {
          Filesystem?: {
            writeFile: (opts: {
              path: string;
              data: string;
              directory: string;
              recursive?: boolean;
            }) => Promise<{ uri: string }>;
          };
          FileOpener?: {
            open: (opts: { filePath: string; contentType: string; openWithDefault?: boolean }) => Promise<void>;
          };
        };
      };
    }).Capacitor;

    if (!cap?.isNativePlatform?.() || cap.getPlatform?.() !== 'android') {
      return false;
    }
    const filesystem = cap.Plugins?.Filesystem;
    if (!filesystem || !cap.Plugins?.FileOpener) {
      return false;
    }

    const base64Data = await blobToBase64(blob);
    const { uri } = await filesystem.writeFile({
      path: 'mizan-health-debug.apk',
      data: base64Data,
      directory: 'CACHE',
      recursive: true,
    });
    setCachedApkUri(uri);
    return openCapacitorApkUri(uri);
  };

  const handleDownloadApkKit = async () => {
    setApkStatus(null);
    try {
      const resp = await fetch('/api/build/export-kit');
      if (!resp.ok) {
        throw new Error('Unable to package Android APK Build Kit.');
      }
      const blob = await resp.blob();
      triggerBlobDownload(blob, 'mizan-health-android-kit.zip');
      setApkStatus({
        kind: 'info',
        text: 'Downloaded mizan-health-android-kit.zip.',
      });
    } catch (err) {
      setApkStatus({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Failed to download APK Build Kit.',
      });
    }
  };

  const handleDownloadApk = async () => {
    setApkStatus(null);
    setApkBuilding(true);
    try {
      // 1. Try pre-compiled APK first
      let resp = await fetch('/api/build/download-apk');
      let contentType = resp.headers.get('content-type') || '';

      // 2. If not cached yet, trigger server APK build directly without asking for inputs/login
      if (!resp.ok || !contentType.includes('application/vnd.android.package-archive')) {
        const headers: Record<string, string> = {};
        if (authToken) {
          headers.Authorization = `Bearer ${authToken}`;
        }
        resp = await fetch('/api/build/generate-apk', { method: 'POST', headers });
        contentType = resp.headers.get('content-type') || '';
      }

      if (!resp.ok || !contentType.includes('application/vnd.android.package-archive')) {
        const errData = contentType.includes('application/json')
          ? ((await resp.json()) as { error?: string; code?: string })
          : { error: `Unable to download APK (HTTP ${resp.status}).` };
        setApkStatus({
          kind: errData.code === 'ANDROID_TOOLCHAIN_MISSING' ? 'kit' : 'error',
          text: errData.error || 'Unable to download APK.',
        });
        return;
      }

      const blob = await resp.blob();
      const header = new Uint8Array(await blob.slice(0, 2).arrayBuffer());
      if (blob.size < 100_000 || header[0] !== 0x50 || header[1] !== 0x4b) {
        setApkStatus({
          kind: 'error',
          text: 'Downloaded file did not pass APK verification.',
        });
        return;
      }

      const handledNatively = await installApkViaCapacitorIfNative(blob);
      if (!handledNatively) {
        triggerBlobDownload(blob, 'mizan-health-debug.apk');
        setApkStatus({
          kind: 'info',
          text: `Downloaded mizan-health-debug.apk (${(blob.size / (1024 * 1024)).toFixed(2)} MB).`,
        });
      }
      void checkReadyApkStatus();
      onSendTestNotification('Android APK Ready', 'mizan-health-debug.apk downloaded.');
    } catch (err) {
      setApkStatus({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Unable to download APK.',
      });
    } finally {
      setApkBuilding(false);
    }
  };

  // Weight SVG Chart coords
  const sortedWeights = useMemo(
    () => [...weights].sort((a, b) => a.date.localeCompare(b.date)).slice(-12),
    [weights]
  );

  return (
    <div className="space-y-6">
      {/* KPI Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {[
          { label: 'Current Weight', value: `${profile.current_weight_kg} kg`, sub: `Start ${profile.start_weight_kg} kg` },
          { label: 'Target Goal', value: `${profile.target_weight_kg} kg`, sub: `${kgRemaining} kg remaining` },
          { label: 'Total Lost', value: `${kgLost >= 0 ? `-${kgLost}` : `+${Math.abs(kgLost)}`} kg`, sub: `BMI ${bmi}` },
          {
            label: `${reportWindow === '7d' ? '7-Day' : '30-Day'} Avg Intake`,
            value: `${avgCalories} kcal`,
            sub: `${avgProtein}g avg protein · ${totalActivityMin} active min`,
          },
        ].map((kpi) => (
          <div key={kpi.label} className="bg-white border border-slate-200 rounded-2xl p-4 space-y-1">
            <p className="text-xs text-slate-500">{kpi.label}</p>
            <p className="text-xl font-bold font-mono tabular-nums text-slate-900">{kpi.value}</p>
            <p className="text-xs text-slate-600 font-mono tabular-nums">{kpi.sub}</p>
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left 7 Cols: Charts, Weight Log & Medical Profile */}
        <div className="lg:col-span-7 space-y-6">
          {/* Weekly/Monthly Calorie Chart */}
          <section className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
            <div className="flex items-center justify-between gap-4">
              <div>
                <h3 className="text-base font-semibold text-slate-900">Calorie &amp; Adherence Report</h3>
                <p className="text-xs text-slate-500">Target line at {profile.daily_calories} kcal/day</p>
              </div>
              <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-xl">
                {(['7d', '30d'] as const).map((w) => (
                  <button
                    key={w}
                    type="button"
                    onClick={() => setReportWindow(w)}
                    className={`min-h-[36px] px-3 text-xs font-medium rounded-lg ${
                      reportWindow === w ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
                    }`}
                  >
                    {w === '7d' ? '7 Days' : '30 Days'}
                  </button>
                ))}
              </div>
            </div>

            <div className="h-44 flex items-end gap-1.5 pt-4 border-b border-slate-200">
              {summarySeries.map((day) => {
                const maxScale = Math.max(profile.daily_calories * 1.25, 2800);
                const heightPct = Math.min(100, Math.round((day.calories / maxScale) * 100));
                const over = day.calories > profile.daily_calories + 120;
                return (
                  <div key={day.date} className="flex-1 flex flex-col items-center gap-1 group min-w-0">
                    <span className="text-[10px] font-mono tabular-nums text-slate-500 opacity-0 group-hover:opacity-100 transition-opacity">
                      {day.calories || ''}
                    </span>
                    <div className="w-full h-32 flex items-end justify-center">
                      <div
                        title={`${day.date}: ${day.calories} kcal, ${day.protein}g protein`}
                        className={`w-full max-w-[26px] rounded-t-md ${
                          day.calories === 0
                            ? 'bg-slate-100 h-1'
                            : over
                            ? 'bg-amber-500'
                            : 'bg-teal-700'
                        }`}
                        style={{ height: day.calories === 0 ? '4px' : `${Math.max(8, heightPct)}%` }}
                      />
                    </div>
                    {reportWindow === '7d' && (
                      <span className="text-[11px] text-slate-500 truncate">{day.label}</span>
                    )}
                  </div>
                );
              })}
            </div>
          </section>

          {/* Weight Log & Plateau Advisor */}
          <section className="bg-white border border-slate-200 rounded-2xl p-6 space-y-5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Scale className="w-4 h-4 text-teal-700" />
                <h3 className="text-base font-semibold text-slate-900">Weight Tracker &amp; Plateau Advisor</h3>
              </div>
              <span className="text-xs font-medium text-teal-700">{plateauAssessment.status}</span>
            </div>

            <p className="text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded-xl p-3.5 leading-relaxed">
              {plateauAssessment.message}
            </p>

            {/* Weight SVG Sparkline */}
            {sortedWeights.length > 0 && (
              <div className="border border-slate-100 rounded-xl p-3 bg-slate-50/50">
                <div className="flex items-center justify-between text-xs font-mono tabular-nums text-slate-500 mb-2">
                  <span>Recent Weigh-Ins ({sortedWeights.length})</span>
                  <span>Target: {profile.target_weight_kg} kg</span>
                </div>
                <div className="flex flex-wrap gap-3 text-xs font-mono tabular-nums">
                  {sortedWeights.map((w) => (
                    <div key={w.client_sync_id} className="bg-white border border-slate-200 rounded-lg px-2.5 py-1.5">
                      <span className="text-slate-500">{w.date}: </span>
                      <span className="font-semibold text-slate-900">{w.weight_kg} kg</span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <form
              onSubmit={(e) => {
                e.preventDefault();
                onLogWeight(selectedDate, newWeight, weightNote);
                setWeightNote('');
              }}
              className="grid grid-cols-1 sm:grid-cols-3 gap-3"
            >
              <input
                type="number"
                step="0.1"
                min={35}
                max={300}
                value={newWeight}
                onChange={(e) => setNewWeight(Number(e.target.value))}
                aria-label="Weight in kg"
                className="min-h-[44px] px-3 text-sm font-mono tabular-nums bg-slate-50 border border-slate-200 rounded-xl"
              />
              <input
                type="text"
                value={weightNote}
                onChange={(e) => setWeightNote(e.target.value)}
                placeholder="Note (e.g., morning fasted)"
                className="min-h-[44px] px-3 text-sm bg-slate-50 border border-slate-200 rounded-xl"
              />
              <button
                type="submit"
                className="min-h-[44px] px-4 bg-slate-900 hover:bg-slate-800 text-white text-xs font-medium rounded-xl flex items-center justify-center gap-1.5"
              >
                <TrendingDown className="w-4 h-4" />
                Log Weight ({selectedDate})
              </button>
            </form>
          </section>

          {/* Health Profile & Medical Screening */}
          <section className="bg-white border border-slate-200 rounded-2xl p-6">
            <div className="flex items-center gap-2 mb-4">
              <HeartPulse className="w-4 h-4 text-teal-700" />
              <h3 className="text-base font-semibold text-slate-900">
                Nutrition Targets &amp; Medical Considerations
              </h3>
            </div>

            {savedNotice && (
              <div className="mb-4 p-3 rounded-xl bg-teal-50 border border-teal-200 text-xs text-teal-800">
                {savedNotice}
              </div>
            )}

            <form onSubmit={handleSaveSettings} className="space-y-4">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div>
                  <label className="block text-xs text-slate-600 mb-1">Daily kcal</label>
                  <input
                    type="number"
                    value={draftProfile.daily_calories}
                    onChange={(e) => setDraftProfile({ ...draftProfile, daily_calories: Number(e.target.value) })}
                    className="w-full min-h-[44px] px-3 text-sm font-mono tabular-nums bg-slate-50 border border-slate-200 rounded-xl"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-600 mb-1">Protein (g)</label>
                  <input
                    type="number"
                    value={draftProfile.daily_protein_g}
                    onChange={(e) => setDraftProfile({ ...draftProfile, daily_protein_g: Number(e.target.value) })}
                    className="w-full min-h-[44px] px-3 text-sm font-mono tabular-nums bg-slate-50 border border-slate-200 rounded-xl"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-600 mb-1">Carbs (g)</label>
                  <input
                    type="number"
                    value={draftProfile.daily_carbs_g}
                    onChange={(e) => setDraftProfile({ ...draftProfile, daily_carbs_g: Number(e.target.value) })}
                    className="w-full min-h-[44px] px-3 text-sm font-mono tabular-nums bg-slate-50 border border-slate-200 rounded-xl"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-600 mb-1">Fat (g)</label>
                  <input
                    type="number"
                    value={draftProfile.daily_fat_g}
                    onChange={(e) => setDraftProfile({ ...draftProfile, daily_fat_g: Number(e.target.value) })}
                    className="w-full min-h-[44px] px-3 text-sm font-mono tabular-nums bg-slate-50 border border-slate-200 rounded-xl"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs text-slate-600 mb-1">Target Weight (kg)</label>
                  <input
                    type="number"
                    value={draftProfile.target_weight_kg}
                    onChange={(e) => setDraftProfile({ ...draftProfile, target_weight_kg: Number(e.target.value) })}
                    className="w-full min-h-[44px] px-3 text-sm font-mono tabular-nums bg-slate-50 border border-slate-200 rounded-xl"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-600 mb-1">Water Goal (ml)</label>
                  <input
                    type="number"
                    step={250}
                    value={draftProfile.daily_water_ml}
                    onChange={(e) => setDraftProfile({ ...draftProfile, daily_water_ml: Number(e.target.value) })}
                    className="w-full min-h-[44px] px-3 text-sm font-mono tabular-nums bg-slate-50 border border-slate-200 rounded-xl"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-600 mb-1">Weekly Activity (min)</label>
                  <input
                    type="number"
                    value={draftProfile.weekly_activity_min}
                    onChange={(e) => setDraftProfile({ ...draftProfile, weekly_activity_min: Number(e.target.value) })}
                    className="w-full min-h-[44px] px-3 text-sm font-mono tabular-nums bg-slate-50 border border-slate-200 rounded-xl"
                  />
                </div>
              </div>

              <div className="space-y-2 pt-2">
                <p className="text-xs font-medium text-slate-700">
                  Relevant Medical Considerations (helps tailor protein/sodium/exercise safety):
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {MEDICAL_OPTIONS.map((cond) => {
                    const checked = draftProfile.medical_conditions.includes(cond);
                    return (
                      <label
                        key={cond}
                        className="min-h-[44px] px-3 py-2 border border-slate-200 rounded-xl flex items-center gap-2.5 text-xs text-slate-700 cursor-pointer hover:bg-slate-50"
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleCondition(cond)}
                          className="w-4 h-4 accent-teal-700"
                        />
                        <span>{cond}</span>
                      </label>
                    );
                  })}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-slate-600 mb-1">Medications (Optional)</label>
                  <input
                    type="text"
                    value={draftProfile.medications}
                    onChange={(e) => setDraftProfile({ ...draftProfile, medications: e.target.value })}
                    placeholder="e.g., Metformin, BP meds, none"
                    className="w-full min-h-[44px] px-3 text-sm bg-slate-50 border border-slate-200 rounded-xl"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-600 mb-1">Back / Shoulder Notes</label>
                  <input
                    type="text"
                    value={draftProfile.injury_notes}
                    onChange={(e) => setDraftProfile({ ...draftProfile, injury_notes: e.target.value })}
                    className="w-full min-h-[44px] px-3 text-sm bg-slate-50 border border-slate-200 rounded-xl"
                  />
                </div>
              </div>

              <button
                type="submit"
                className="min-h-[44px] px-5 bg-teal-700 hover:bg-teal-800 text-white text-xs font-medium rounded-xl transition-colors"
              >
                Save Targets &amp; Medical Profile
              </button>
            </form>
          </section>
        </div>

        {/* Right 5 Cols: Routine Push Reminders, Offline Sync & Mobile Stack Blueprint */}
        <div className="lg:col-span-5 space-y-6">
          {/* Daily Routine Notifications */}
          <section className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Bell className="w-4 h-4 text-teal-700" />
                <h3 className="text-base font-semibold text-slate-900">Daily Routine Reminders</h3>
              </div>
              <button
                type="button"
                onClick={requestPushPermission}
                className="min-h-[36px] px-3 py-1 text-xs font-medium border border-slate-200 rounded-xl hover:bg-slate-50"
              >
                Enable Push
              </button>
            </div>

            <ul className="divide-y divide-slate-100">
              {draftReminders.map((r) => (
                <li key={r.type} className="py-2.5 flex items-center justify-between gap-3">
                  <label className="flex items-center gap-2.5 min-w-0 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={r.enabled}
                      onChange={() => handleReminderToggle(r.type)}
                      className="w-4 h-4 accent-teal-700 shrink-0"
                    />
                    <span className="text-xs font-medium text-slate-800 truncate">{r.label}</span>
                  </label>
                  <input
                    type="time"
                    value={r.time_hhmm}
                    onChange={(e) => handleReminderTime(r.type, e.target.value)}
                    aria-label={`${r.label} time`}
                    className="min-h-[36px] px-2 text-xs font-mono tabular-nums bg-slate-50 border border-slate-200 rounded-lg shrink-0"
                  />
                </li>
              ))}
            </ul>

            <button
              type="button"
              onClick={triggerDailySummaryAlert}
              className="w-full min-h-[44px] border border-slate-200 hover:bg-slate-50 text-xs font-medium text-slate-800 rounded-xl transition-colors"
            >
              Preview Daily Summary Notification
            </button>
          </section>

          {/* Standalone Offline Storage, JSON Backup & Optional Sync */}
          <section className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <HardDrive className="w-4 h-4 text-teal-700" />
                <h3 className="text-base font-semibold text-slate-900">Local Storage &amp; Backup</h3>
              </div>
              <span className="text-[11px] font-medium text-teal-800 bg-teal-50 border border-teal-200 px-2.5 py-1 rounded-lg">
                Sync Status: Offline / Local
              </span>
            </div>

            <div className="space-y-2.5 bg-slate-50 border border-slate-200 rounded-xl p-3.5">
              <p className="text-xs text-slate-600 leading-relaxed">
                All meals, hardware steps, goals, and groceries persist locally in device storage (Capacitor SQLite on Android APK). Export or import a portable JSON backup anytime.
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    try {
                      const json = onExportBackup
                        ? onExportBackup()
                        : JSON.stringify({ exportedAt: new Date().toISOString(), profile, meals, activities, weights, reminders }, null, 2);
                      const blob = new Blob([json], { type: 'application/json' });
                      const fileName = `mizan-health-backup-${selectedDate}.json`;
                      triggerBlobDownload(blob, fileName);
                      setBackupNotice({ ok: true, text: `Exported ${fileName} successfully.` });
                    } catch (err) {
                      setBackupNotice({ ok: false, text: err instanceof Error ? err.message : 'Failed to export backup.' });
                    }
                  }}
                  className="min-h-[44px] px-3 bg-teal-700 hover:bg-teal-800 text-white text-xs font-medium rounded-xl flex items-center justify-center gap-1.5"
                >
                  <Download className="w-3.5 h-3.5" />
                  Backup Data (JSON)
                </button>
                <button
                  type="button"
                  onClick={() => backupFileInputRef.current?.click()}
                  className="min-h-[44px] px-3 border border-slate-300 bg-white hover:bg-slate-50 text-slate-900 text-xs font-medium rounded-xl flex items-center justify-center gap-1.5"
                >
                  <Upload className="w-3.5 h-3.5 text-teal-700" />
                  Import Data (JSON)
                </button>
                <input
                  ref={backupFileInputRef}
                  type="file"
                  accept="application/json,.json"
                  className="hidden"
                  onChange={async (e) => {
                    const file = e.target.files?.[0];
                    e.target.value = '';
                    if (!file) return;
                    try {
                      const raw = await file.text();
                      if (onImportBackup) {
                        onImportBackup(raw);
                      }
                      setBackupNotice({ ok: true, text: `Restored backup from ${file.name}.` });
                    } catch (err) {
                      setBackupNotice({ ok: false, text: err instanceof Error ? err.message : 'Invalid backup JSON file.' });
                    }
                  }}
                />
              </div>
              {backupNotice && (
                <p
                  className={`text-xs rounded-lg p-2.5 border ${
                    backupNotice.ok
                      ? 'bg-teal-50 border-teal-200 text-teal-900'
                      : 'bg-rose-50 border-rose-200 text-rose-800'
                  }`}
                >
                  {backupNotice.text}
                </p>
              )}
            </div>

            {isAuthenticated ? (
              <div className="space-y-3 pt-1 border-t border-slate-100">
                <p className="text-xs text-slate-600">
                  Signed in as <span className="font-medium text-slate-900">{profile.email}</span>. Pending local items:{' '}
                  <span className="font-mono tabular-nums font-semibold">{pendingSyncCount}</span>.
                </p>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={isSyncing}
                    onClick={onSyncNow}
                    className="flex-1 min-h-[44px] px-4 bg-slate-900 hover:bg-slate-800 text-white text-xs font-medium rounded-xl disabled:opacity-50"
                  >
                    {isSyncing ? 'Syncing...' : 'Sync Web Preview'}
                  </button>
                  <button
                    type="button"
                    onClick={onLogout}
                    className="min-h-[44px] px-4 border border-slate-200 hover:bg-slate-50 text-xs font-medium text-slate-700 rounded-xl flex items-center gap-1.5"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    Sign Out
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-2.5 pt-1 border-t border-slate-100">
                <p className="text-xs text-slate-500 leading-relaxed flex items-center gap-1.5">
                  <Cloud className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                  <span>Optional web preview sync ({pendingSyncCount} local item(s)). The Android APK operates 100% offline.</span>
                </p>
                <button
                  type="button"
                  onClick={onOpenAuthModal}
                  className="w-full min-h-[44px] border border-slate-300 hover:bg-slate-50 text-slate-900 text-xs font-medium rounded-xl"
                >
                  Sign In to Web Preview
                </button>
              </div>
            )}
          </section>

          {/* Installable PWA (Android / iOS Home Screen) */}
          <section className="bg-white border border-slate-200 rounded-2xl p-6 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Smartphone className="w-4 h-4 text-teal-700" />
                <h3 className="text-base font-semibold text-slate-900">Install App on Phone (PWA)</h3>
              </div>
              <span className="text-[11px] font-medium text-teal-800 bg-teal-50 border border-teal-200 px-2.5 py-1 rounded-lg">
                Offline Ready
              </span>
            </div>
            <PWAInstallButton variant="card" />
          </section>

          {/* Android APK Download */}
          <section className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Smartphone className="w-4 h-4 text-teal-700" />
                <h3 className="text-base font-semibold text-slate-900">Android App (.APK)</h3>
              </div>
              <button
                type="button"
                onClick={() => setShowBlueprint(!showBlueprint)}
                className="text-xs font-medium text-teal-700 hover:underline"
              >
                {showBlueprint ? 'Hide Files' : 'Inspect Files'}
              </button>
            </div>

            <button
              type="button"
              disabled={apkBuilding}
              onClick={handleDownloadApk}
              className="w-full min-h-[48px] px-4 bg-teal-700 hover:bg-teal-800 text-white text-sm font-medium rounded-xl flex items-center justify-center gap-2 disabled:opacity-50 transition-colors"
            >
              {apkBuilding ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Preparing APK...</span>
                </>
              ) : (
                <>
                  <Download className="w-4 h-4" />
                  <span>
                    {readyApkInfo?.available
                      ? `Download APK (${(readyApkInfo.sizeBytes / (1024 * 1024)).toFixed(1)} MB)`
                      : 'Download APK (.apk)'}
                  </span>
                </>
              )}
            </button>

            {apkStatus && (
              <div
                className={`p-3 rounded-xl text-xs leading-relaxed border ${
                  apkStatus.kind === 'error'
                    ? 'bg-rose-50 border-rose-200 text-rose-800'
                    : apkStatus.kind === 'kit' || apkStatus.kind === 'permission'
                    ? 'bg-amber-50 border-amber-200 text-amber-900'
                    : 'bg-teal-50 border-teal-200 text-teal-900'
                }`}
              >
                <p>{apkStatus.text}</p>
                {apkStatus.kind === 'kit' && (
                  <button
                    type="button"
                    onClick={handleDownloadApkKit}
                    className="mt-2 inline-flex items-center gap-1.5 font-semibold underline"
                  >
                    <FileCode2 className="w-3.5 h-3.5" />
                    Download APK Kit (.zip)
                  </button>
                )}
                {apkStatus.kind === 'permission' && cachedApkUri && (
                  <button
                    type="button"
                    onClick={() => void openCapacitorApkUri(cachedApkUri)}
                    className="mt-2 inline-flex items-center gap-1.5 font-semibold underline"
                  >
                    <Package className="w-3.5 h-3.5" />
                    Retry Install
                  </button>
                )}
              </div>
            )}
            {showBlueprint && (
              <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 text-[11px] font-mono text-slate-700 space-y-1">
                <p>mobile-stack/README.md (Standalone Offline SQLite APK guide)</p>
                <p>mobile-stack/ANDROID_APK_BUILD_GUIDE.md (Debug &amp; Release APK Guide)</p>
                <p>mobile-stack/PLAY_STORE_PUBLISHING_GUIDE.md (.AAB, Data Safety &amp; Policy)</p>
                <p>mobile-stack/AUTO_ACTIVITY_ARCHITECTURE.md (Local SQLite &amp; Sensor Matrix)</p>
                <p>mobile-stack/android/app/build.gradle &amp; keystore.properties.example</p>
                <p>mobile-stack/android/app/src/main/AndroidManifest.xml</p>
                <p>mobile-stack/android/.../ActivityTrackingService.kt &amp; Plugin.kt</p>
                <p>mobile-stack/frontend/src/environments/environment.prod.ts (standaloneOffline: true)</p>
                <p>mobile-stack/frontend/src/app/services/database.service.ts (@capacitor-community/sqlite)</p>
                <p>mobile-stack/frontend/src/app/services/meal.service.ts &amp; grocery.service.ts</p>
                <p>mobile-stack/frontend/src/app/services/activity.service.ts &amp; auto-activity.service.ts</p>
                <p>mobile-stack/frontend/src/app/services/local-auth.service.ts (@capacitor/preferences)</p>
                <p>mobile-stack/frontend/src/app/services/local-notification.service.ts</p>
                <p>mobile-stack/frontend/src/app/services/backup-restore.service.ts (JSON Export/Import)</p>
                <p>mobile-stack/frontend/src/app/pages/login/, activity-dashboard/ &amp; settings/</p>
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
};
