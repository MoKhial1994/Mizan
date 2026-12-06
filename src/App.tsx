import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  BarChart3,
  Bell,
  CalendarDays,
  Footprints,
  Plus,
  ShoppingBasket,
  Utensils,
  X,
} from 'lucide-react';
import { ActivityView } from './components/ActivityView';
import { MealPlanView } from './components/MealPlanView';
import { PantryView } from './components/PantryView';
import { PrintablePlan } from './components/PrintablePlan';
import { ReportsProfileView } from './components/ReportsProfileView';
import { TodayView } from './components/TodayView';
import {
  apiRequest,
  flushSyncQueue,
  loadCachedWorkspace,
  loadSyncQueue,
  LocalWorkspace,
  saveCachedWorkspace,
  saveSyncQueue,
  todayISO,
} from './services/healthStore';
import { signInWithGoogleWeb, signOutGoogleWeb } from './services/firebaseAuth';
import {
  ActivityLog,
  ActivitySession,
  FoodItem,
  GroceryItem,
  MealLog,
  PlanMealSlot,
  Reminder,
  SyncQueueItem,
  UserProfile,
} from './types';

type TabKey = 'today' | 'plan' | 'activity' | 'pantry' | 'reports';

const TABS: { key: TabKey; label: string; mobileLabel: string; Icon: React.FC<{ className?: string }> }[] = [
  { key: 'today', label: 'Today', mobileLabel: 'Today', Icon: Utensils },
  { key: 'plan', label: 'Meal Plan', mobileLabel: 'Plan', Icon: CalendarDays },
  { key: 'activity', label: 'Activity', mobileLabel: 'Activity', Icon: Footprints },
  { key: 'pantry', label: 'Pantry', mobileLabel: 'Pantry', Icon: ShoppingBasket },
  { key: 'reports', label: 'Reports', mobileLabel: 'Reports', Icon: BarChart3 },
];

export default function App() {
  const [activeTab, setActiveTab] = useState<TabKey>('today');
  const [selectedDate, setSelectedDate] = useState<string>(todayISO());
  const [workspace, setWorkspace] = useState<LocalWorkspace>(() => loadCachedWorkspace());
  const [syncQueue, setSyncQueue] = useState<SyncQueueItem[]>(() => loadSyncQueue());

  // JWT token kept strictly in React memory (never persisted to localStorage)
  const [authToken, setAuthToken] = useState<string | null>(null);
  const [isSyncing, setIsSyncing] = useState(false);
  const [showAuthModal, setShowAuthModal] = useState(false);
  const [authMode, setAuthMode] = useState<'login' | 'register'>('register');
  const [authEmail, setAuthEmail] = useState('');
  const [authPassword, setAuthPassword] = useState('');
  const [authName, setAuthName] = useState('Personal Plan');
  const [authError, setAuthError] = useState<string | null>(null);
  const [authBusy, setAuthBusy] = useState(false);

  const [alertBanner, setAlertBanner] = useState<{ title: string; body: string } | null>(null);
  const firedTodayRef = useRef<Set<string>>(new Set());

  // Persist offline-first workspace cache
  useEffect(() => {
    saveCachedWorkspace(workspace);
  }, [workspace]);

  useEffect(() => {
    saveSyncQueue(syncQueue);
  }, [syncQueue]);

  // Fetch public Egyptian food catalog from backend when available
  useEffect(() => {
    apiRequest<FoodItem[]>('/api/foods')
      .then((foods) => {
        if (Array.isArray(foods) && foods.length > 0) {
          setWorkspace((prev) => ({ ...prev, foods }));
        }
      })
      .catch(() => {
        // Offline or unreachable — retain cached seed catalog
      });
  }, []);

  const triggerNotification = useCallback((title: string, body: string) => {
    setAlertBanner({ title, body });
    if (typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'granted') {
      try {
        new Notification(title, { body });
      } catch {
        // Ignore browser notification errors inside sandboxed iframes
      }
    }
  }, []);

  // Routine reminder check loop (every 30s)
  useEffect(() => {
    const checkReminders = () => {
      const now = new Date();
      const hhmm = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
      const today = todayISO();

      for (const rem of workspace.reminders) {
        if (!rem.enabled) continue;
        const key = `${today}:${rem.type}:${hhmm}`;
        if (rem.time_hhmm === hhmm && !firedTodayRef.current.has(key)) {
          firedTodayRef.current.add(key);
          triggerNotification(rem.label, `Scheduled reminder for ${hhmm}`);
        }
      }
    };

    const timer = setInterval(checkReminders, 30000);
    return () => clearInterval(timer);
  }, [workspace.reminders, triggerNotification]);

  const hydrateFromServer = useCallback(async (token: string) => {
    setIsSyncing(true);
    try {
      await flushSyncQueue(token);
      setSyncQueue(loadSyncQueue());

      const data = await apiRequest<{
        user: UserProfile;
        meals: MealLog[];
        activities: ActivityLog[];
        activitySessions: ActivitySession[];
        waterLogs: { date: string; amount_ml: number }[];
        weights: LocalWorkspace['weights'];
        grocery: GroceryItem[];
        reminders: Reminder[];
      }>('/api/workspace', {}, token);

      const waterMap: Record<string, number> = {};
      for (const w of data.waterLogs) {
        waterMap[w.date] = w.amount_ml;
      }

      setWorkspace((prev) => ({
        ...prev,
        profile: data.user,
        meals: data.meals,
        activities: data.activities,
        activitySessions: Array.isArray(data.activitySessions) ? data.activitySessions : prev.activitySessions,
        waterLogs: waterMap,
        weights: data.weights.length > 0 ? data.weights : prev.weights,
        grocery: data.grocery.length > 0 ? data.grocery : prev.grocery,
        reminders: data.reminders.length > 0 ? data.reminders : prev.reminders,
      }));
    } catch {
      // Keep offline cache on failure
    } finally {
      setIsSyncing(false);
    }
  }, []);

  // Auto-sync when coming online while signed in
  useEffect(() => {
    const handleOnline = () => {
      if (authToken) {
        hydrateFromServer(authToken);
      }
    };
    window.addEventListener('online', handleOnline);
    return () => window.removeEventListener('online', handleOnline);
  }, [authToken, hydrateFromServer]);

  const enqueueAndSync = useCallback(
    (item: SyncQueueItem) => {
      setSyncQueue((prev) => [...prev, item]);
      if (authToken && navigator.onLine) {
        setTimeout(() => {
          flushSyncQueue(authToken).then(() => setSyncQueue(loadSyncQueue()));
        }, 50);
      }
    },
    [authToken]
  );

  // --- Domain Mutations (Optimistic Offline-First + Background SQLite Sync) ---
  const handleAddMeal = (meal: Omit<MealLog, 'id' | 'created_at'>) => {
    const optimistic: MealLog = {
      ...meal,
      id: Date.now(),
      created_at: new Date().toISOString(),
    };
    setWorkspace((prev) => ({ ...prev, meals: [optimistic, ...prev.meals] }));
    enqueueAndSync({
      id: crypto.randomUUID(),
      entity: 'meal',
      payload: meal as unknown as Record<string, unknown>,
      createdAt: new Date().toISOString(),
    });
  };

  const handleDeleteMeal = (syncId: string) => {
    setWorkspace((prev) => ({
      ...prev,
      meals: prev.meals.filter((m) => m.client_sync_id !== syncId),
    }));
    enqueueAndSync({
      id: crypto.randomUUID(),
      entity: 'meal_delete',
      payload: { client_sync_id: syncId },
      createdAt: new Date().toISOString(),
    });
  };

  const handleLogPlanMeal = (slot: PlanMealSlot, date: string) => {
    const newEntries: MealLog[] = slot.items.map((item) => {
      const syncId = crypto.randomUUID();
      const payload = {
        date,
        meal_type: slot.meal_type,
        food_id: null,
        food_name: item.foodName,
        grams: item.grams,
        weight_state: item.weightState,
        calories: item.calories,
        protein_g: item.protein_g,
        carbs_g: item.carbs_g,
        fat_g: item.fat_g,
        photo_data_url: null,
        notes: slot.title,
        client_sync_id: syncId,
      };
      enqueueAndSync({
        id: crypto.randomUUID(),
        entity: 'meal',
        payload,
        createdAt: new Date().toISOString(),
      });
      return {
        ...payload,
        id: Date.now() + Math.floor(Math.random() * 1000),
        created_at: new Date().toISOString(),
      };
    });

    setWorkspace((prev) => ({
      ...prev,
      meals: [...newEntries, ...prev.meals],
    }));
  };

  const handleUpdateWater = (date: string, amountMl: number) => {
    setWorkspace((prev) => ({
      ...prev,
      waterLogs: { ...prev.waterLogs, [date]: amountMl },
    }));
    enqueueAndSync({
      id: crypto.randomUUID(),
      entity: 'water',
      payload: { date, amount_ml: amountMl },
      createdAt: new Date().toISOString(),
    });
  };

  const handleAddActivity = (activity: Omit<ActivityLog, 'id' | 'created_at'>) => {
    const optimistic: ActivityLog = {
      ...activity,
      id: Date.now(),
      created_at: new Date().toISOString(),
    };
    setWorkspace((prev) => ({
      ...prev,
      activities: [optimistic, ...prev.activities],
    }));
    enqueueAndSync({
      id: crypto.randomUUID(),
      entity: 'activity',
      payload: activity as unknown as Record<string, unknown>,
      createdAt: new Date().toISOString(),
    });
  };

  const handleDeleteActivity = (syncId: string) => {
    setWorkspace((prev) => ({
      ...prev,
      activities: prev.activities.filter((a) => a.client_sync_id !== syncId),
    }));
    enqueueAndSync({
      id: crypto.randomUUID(),
      entity: 'activity_delete',
      payload: { client_sync_id: syncId },
      createdAt: new Date().toISOString(),
    });
  };

  const handleSaveAutoSession = (session: ActivitySession) => {
    setWorkspace((prev) => {
      const exists = prev.activitySessions.some((s) => s.client_sync_id === session.client_sync_id);
      const next = exists
        ? prev.activitySessions.map((s) => (s.client_sync_id === session.client_sync_id ? session : s))
        : [session, ...prev.activitySessions];
      return { ...prev, activitySessions: next };
    });
    enqueueAndSync({
      id: crypto.randomUUID(),
      entity: 'activity_session_sync',
      payload: session as unknown as Record<string, unknown>,
      createdAt: new Date().toISOString(),
    });
  };

  const handleDeleteAutoSession = (syncId: string) => {
    setWorkspace((prev) => ({
      ...prev,
      activitySessions: prev.activitySessions.filter((s) => s.client_sync_id !== syncId),
    }));
    enqueueAndSync({
      id: crypto.randomUUID(),
      entity: 'activity_session_delete',
      payload: { client_sync_id: syncId },
      createdAt: new Date().toISOString(),
    });
  };

  const handleUpsertGrocery = (item: Omit<GroceryItem, 'id' | 'updated_at'>) => {
    const now = new Date().toISOString();
    setWorkspace((prev) => {
      const exists = prev.grocery.some((g) => g.client_sync_id === item.client_sync_id);
      const nextGrocery = exists
        ? prev.grocery.map((g) =>
            g.client_sync_id === item.client_sync_id ? { ...g, ...item, updated_at: now } : g
          )
        : [{ ...item, id: Date.now(), updated_at: now }, ...prev.grocery];
      return { ...prev, grocery: nextGrocery };
    });

    if (item.quantity <= item.low_stock_threshold) {
      triggerNotification('Low Stock Alert', `${item.name} is down to ${item.quantity} ${item.unit}. Added to restock list.`);
    }

    enqueueAndSync({
      id: crypto.randomUUID(),
      entity: 'grocery_upsert',
      payload: item as unknown as Record<string, unknown>,
      createdAt: now,
    });
  };

  const handleDeleteGrocery = (syncId: string) => {
    setWorkspace((prev) => ({
      ...prev,
      grocery: prev.grocery.filter((g) => g.client_sync_id !== syncId),
    }));
    enqueueAndSync({
      id: crypto.randomUUID(),
      entity: 'grocery_delete',
      payload: { client_sync_id: syncId },
      createdAt: new Date().toISOString(),
    });
  };

  const handleLogWeight = (date: string, weightKg: number, notes: string) => {
    const syncId = crypto.randomUUID();
    const entry = {
      id: Date.now(),
      date,
      weight_kg: weightKg,
      notes,
      client_sync_id: syncId,
      created_at: new Date().toISOString(),
    };
    setWorkspace((prev) => ({
      ...prev,
      profile: { ...prev.profile, current_weight_kg: weightKg },
      weights: [...prev.weights, entry],
    }));
    enqueueAndSync({
      id: crypto.randomUUID(),
      entity: 'weight',
      payload: { date, weight_kg: weightKg, notes, client_sync_id: syncId },
      createdAt: new Date().toISOString(),
    });
  };

  const handleSaveProfile = async (nextProfile: UserProfile) => {
    setWorkspace((prev) => ({ ...prev, profile: nextProfile }));
    if (authToken) {
      try {
        const updated = await apiRequest<UserProfile>(
          '/api/profile',
          { method: 'PUT', body: JSON.stringify(nextProfile) },
          authToken
        );
        setWorkspace((prev) => ({ ...prev, profile: updated }));
      } catch {
        // Offline cache retains changes
      }
    }
  };

  const handleSaveReminders = async (nextReminders: Reminder[]) => {
    setWorkspace((prev) => ({ ...prev, reminders: nextReminders }));
    if (authToken) {
      try {
        await apiRequest('/api/reminders', { method: 'PUT', body: JSON.stringify({ reminders: nextReminders }) }, authToken);
      } catch {
        // Retain local reminders
      }
    }
  };

  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    setAuthBusy(true);
    try {
      const endpoint = authMode === 'register' ? '/api/auth/register' : '/api/auth/login';
      const body =
        authMode === 'register'
          ? {
              email: authEmail,
              password: authPassword,
              name: authName,
              age: workspace.profile.age,
              height_cm: workspace.profile.height_cm,
              current_weight_kg: workspace.profile.current_weight_kg,
              target_weight_kg: workspace.profile.target_weight_kg,
            }
          : { email: authEmail, password: authPassword };

      const res = await apiRequest<{ token: string; user: UserProfile }>(endpoint, {
        method: 'POST',
        body: JSON.stringify(body),
      });

      setAuthToken(res.token);
      setShowAuthModal(false);
      setAuthPassword('');
      await hydrateFromServer(res.token);
      triggerNotification('SQLite Sync Connected', `Signed in as ${res.user.email}. Your data is synced.`);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Authentication failed');
    } finally {
      setAuthBusy(false);
    }
  };

  const handleWebGoogleSignIn = async () => {
    setAuthError(null);
    setAuthBusy(true);
    try {
      const idToken = await signInWithGoogleWeb();
      const res = await apiRequest<{ token: string; user: UserProfile }>('/api/auth/google-login', {
        method: 'POST',
        body: JSON.stringify({ idToken }),
      });
      setAuthToken(res.token);
      setShowAuthModal(false);
      await hydrateFromServer(res.token);
      triggerNotification('Google Sign-In Connected', `Signed in as ${res.user.email}.`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Google Sign-In failed';
      if (msg.toLowerCase().includes('popup-closed-by-user') || msg.toLowerCase().includes('cancelled')) {
        setAuthError('Google Sign-In was cancelled.');
      } else {
        setAuthError(msg);
      }
    } finally {
      setAuthBusy(false);
    }
  };

  return (
    <>
      <div className="min-h-screen bg-slate-50 text-slate-900 pb-20 lg:pb-10 no-print">
        {/* Top Bar Contract: Single-line Brand — 5 concise Nav Links — 1 Primary Action */}
        <header className="sticky top-0 z-30 bg-white/90 backdrop-blur-md border-b border-slate-200">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 h-14 lg:h-16 flex items-center justify-between gap-8">
            <a
              href="#top"
              onClick={(e) => {
                e.preventDefault();
                setActiveTab('today');
              }}
              className="font-display text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
            >
              Mizan Health
            </a>

            <nav className="hidden lg:flex items-center gap-6 text-sm font-medium text-slate-600">
              {TABS.map((tab) => {
                const active = activeTab === tab.key;
                return (
                  <button
                    key={tab.key}
                    type="button"
                    onClick={() => setActiveTab(tab.key)}
                    className={`py-1.5 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                      active
                        ? 'border-teal-700 text-slate-900'
                        : 'border-transparent hover:text-slate-900'
                    }`}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </nav>

            <div className="flex items-center gap-3 shrink-0">
              <button
                type="button"
                onClick={() => (authToken ? setActiveTab('reports') : setShowAuthModal(true))}
                className="min-h-[40px] px-4 py-2 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-xl whitespace-nowrap shrink-0 flex items-center gap-1.5 transition-colors"
              >
                {authToken ? (
                  <>
                    <Plus className="w-3.5 h-3.5 hidden sm:inline" />
                    <span>Synced</span>
                  </>
                ) : (
                  <span>Sign In / Sync</span>
                )}
              </button>
            </div>
          </div>
        </header>

        {/* Routine Notification Banner */}
        {alertBanner && (
          <div className="max-w-7xl mx-auto px-4 sm:px-6 pt-4">
            <div className="bg-slate-900 text-white rounded-xl px-4 py-3 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <Bell className="w-4 h-4 text-teal-400 shrink-0" />
                <p className="text-xs sm:text-sm truncate">
                  <span className="font-semibold">{alertBanner.title}:</span> {alertBanner.body}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setAlertBanner(null)}
                aria-label="Dismiss notification"
                className="min-h-[36px] min-w-[36px] flex items-center justify-center text-slate-300 hover:text-white shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}

        {/* Main Workspace Container */}
        <main className="max-w-7xl mx-auto px-4 sm:px-6 py-6">
          {activeTab === 'today' && (
            <TodayView
              selectedDate={selectedDate}
              onSelectDate={setSelectedDate}
              profile={workspace.profile}
              foods={workspace.foods}
              meals={workspace.meals}
              activities={workspace.activities}
              waterMl={workspace.waterLogs[selectedDate] || 0}
              grocery={workspace.grocery}
              onAddMeal={handleAddMeal}
              onDeleteMeal={handleDeleteMeal}
              onUpdateWater={handleUpdateWater}
              onNavigatePlan={() => setActiveTab('plan')}
              onNavigatePantry={() => setActiveTab('pantry')}
            />
          )}

          {activeTab === 'plan' && (
            <MealPlanView
              selectedDate={selectedDate}
              profile={workspace.profile}
              onLogPlanMeal={handleLogPlanMeal}
              onPrintPlan={() => window.print()}
            />
          )}

          {activeTab === 'activity' && (
            <ActivityView
              selectedDate={selectedDate}
              profile={workspace.profile}
              activities={workspace.activities}
              activitySessions={workspace.activitySessions}
              onAddActivity={handleAddActivity}
              onDeleteActivity={handleDeleteActivity}
              onSaveAutoSession={handleSaveAutoSession}
              onDeleteAutoSession={handleDeleteAutoSession}
            />
          )}

          {activeTab === 'pantry' && (
            <PantryView
              grocery={workspace.grocery}
              onUpsertGrocery={handleUpsertGrocery}
              onDeleteGrocery={handleDeleteGrocery}
            />
          )}

          {activeTab === 'reports' && (
            <ReportsProfileView
              selectedDate={selectedDate}
              profile={workspace.profile}
              meals={workspace.meals}
              activities={workspace.activities}
              weights={workspace.weights}
              reminders={workspace.reminders}
              isAuthenticated={Boolean(authToken)}
              pendingSyncCount={syncQueue.length}
              isSyncing={isSyncing}
              onLogWeight={handleLogWeight}
              onSaveProfile={handleSaveProfile}
              onSaveReminders={handleSaveReminders}
              onSyncNow={() => authToken && hydrateFromServer(authToken)}
              onOpenAuthModal={() => setShowAuthModal(true)}
              onLogout={() => {
                void signOutGoogleWeb();
                setAuthToken(null);
              }}
              onSendTestNotification={triggerNotification}
            />
          )}
        </main>

        {/* Mobile Bottom Tab Bar (Thumb Zone) */}
        <nav
          aria-label="Mobile navigation"
          className="lg:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 backdrop-blur-md border-t border-slate-200 pb-safe"
        >
          <div className="grid grid-cols-5 h-16 items-center">
            {TABS.map(({ key, mobileLabel, Icon }) => {
              const active = activeTab === key;
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => setActiveTab(key)}
                  className={`min-h-[44px] flex flex-col items-center justify-center transition-colors ${
                    active ? 'text-teal-700' : 'text-slate-500 hover:text-slate-800'
                  }`}
                >
                  <Icon className="w-5 h-5" />
                  <span className="text-[11px] font-medium tracking-tight mt-1 whitespace-nowrap">
                    {mobileLabel}
                  </span>
                </button>
              );
            })}
          </div>
        </nav>

        {/* Authentication & SQLite Sync Modal */}
        {showAuthModal && (
          <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-sm flex items-center justify-center p-4">
            <div className="bg-white w-full max-w-md rounded-2xl border border-slate-200 p-6 space-y-5">
              <div className="flex items-center justify-between">
                <h2 className="text-lg font-semibold text-slate-900">
                  {authMode === 'register' ? 'Create Account & Sync SQLite' : 'Sign In to Mizan Health'}
                </h2>
                <button
                  type="button"
                  onClick={() => setShowAuthModal(false)}
                  aria-label="Close"
                  className="min-h-[40px] min-w-[40px] flex items-center justify-center text-slate-500 hover:text-slate-900"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-xl">
                <button
                  type="button"
                  onClick={() => {
                    setAuthMode('register');
                    setAuthError(null);
                  }}
                  className={`min-h-[40px] text-xs font-medium rounded-lg ${
                    authMode === 'register' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
                  }`}
                >
                  Create Account
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAuthMode('login');
                    setAuthError(null);
                  }}
                  className={`min-h-[40px] text-xs font-medium rounded-lg ${
                    authMode === 'login' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
                  }`}
                >
                  Sign In
                </button>
              </div>

              {authError && (
                <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800">
                  {authError}
                </div>
              )}

              <form onSubmit={handleAuthSubmit} className="space-y-3">
                {authMode === 'register' && (
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Profile Name</label>
                    <input
                      type="text"
                      required
                      value={authName}
                      onChange={(e) => setAuthName(e.target.value)}
                      className="w-full min-h-[44px] px-3 text-sm bg-slate-50 border border-slate-200 rounded-xl"
                    />
                  </div>
                )}
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Email Address</label>
                  <input
                    type="email"
                    required
                    value={authEmail}
                    onChange={(e) => setAuthEmail(e.target.value)}
                    placeholder="you@example.com"
                    className="w-full min-h-[44px] px-3 text-sm bg-slate-50 border border-slate-200 rounded-xl"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Password (min 6 characters)</label>
                  <input
                    type="password"
                    required
                    minLength={6}
                    value={authPassword}
                    onChange={(e) => setAuthPassword(e.target.value)}
                    className="w-full min-h-[44px] px-3 text-sm bg-slate-50 border border-slate-200 rounded-xl"
                  />
                </div>

                {authMode === 'register' && (
                  <p className="text-[11px] text-slate-500">
                    Initializes your persistent SQLite workspace with 2,200 kcal targets (32y · 177 cm · 130 kg → 110 kg) and syncs any offline entries.
                  </p>
                )}

                <button
                  type="submit"
                  disabled={authBusy}
                  className="w-full min-h-[48px] bg-teal-700 hover:bg-teal-800 text-white text-sm font-medium rounded-xl disabled:opacity-50"
                >
                  {authBusy
                    ? 'Connecting...'
                    : authMode === 'register'
                    ? 'Create Account & Sync'
                    : 'Sign In'}
                </button>
              </form>

              <div className="relative flex items-center py-1">
                <div className="flex-grow border-t border-slate-200" />
                <span className="px-3 text-xs text-slate-400">or</span>
                <div className="flex-grow border-t border-slate-200" />
              </div>

              <button
                type="button"
                disabled={authBusy}
                onClick={handleWebGoogleSignIn}
                className="w-full min-h-[48px] border border-slate-300 hover:bg-slate-50 text-slate-900 text-sm font-medium rounded-xl flex items-center justify-center gap-2.5 disabled:opacity-50 transition-colors"
              >
                <svg className="w-4 h-4" viewBox="0 0 24 24" aria-hidden="true">
                  <path
                    fill="#4285F4"
                    d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
                  />
                  <path
                    fill="#34A853"
                    d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
                  />
                  <path
                    fill="#FBBC05"
                    d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
                  />
                  <path
                    fill="#EA4335"
                    d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
                  />
                </svg>
                Sign in with Google
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Print-Only PDF Sheet */}
      <PrintablePlan profile={workspace.profile} />
    </>
  );
}
