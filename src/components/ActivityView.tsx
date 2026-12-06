import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  Edit3,
  Footprints,
  Plus,
  Radio,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { CONSERVATIVE_EXERCISES, WALKING_IMAGE_URL } from '../data/egyptianPlanData';
import {
  ActiveAutoSessionState,
  buildFinalizedSession,
  calculateCaloriesBurned,
  classifyActivityWindow,
  haversineMeters,
  RollingSample,
} from '../services/autoActivityEngine';
import { ActivityLog, ActivitySession, DetectedActivityType, UserProfile } from '../types';

interface ActivityViewProps {
  selectedDate: string;
  profile: UserProfile;
  activities: ActivityLog[];
  activitySessions: ActivitySession[];
  onAddActivity: (activity: Omit<ActivityLog, 'id' | 'created_at'>) => void;
  onDeleteActivity: (syncId: string) => void;
  onSaveAutoSession: (session: ActivitySession) => void;
  onDeleteAutoSession: (syncId: string) => void;
}

export const ActivityView: React.FC<ActivityViewProps> = ({
  selectedDate,
  profile,
  activities,
  activitySessions,
  onAddActivity,
  onDeleteActivity,
  onSaveAutoSession,
  onDeleteAutoSession,
}) => {
  // Manual activity form
  const [title, setTitle] = useState(CONSERVATIVE_EXERCISES[0].title);
  const [activityType, setActivityType] = useState(CONSERVATIVE_EXERCISES[0].activity_type);
  const [durationMin, setDurationMin] = useState(30);
  const [caloriesBurned, setCaloriesBurned] = useState(215);
  const [distanceKm, setDistanceKm] = useState(2.2);
  const [steps, setSteps] = useState(2850);
  const [impactLevel, setImpactLevel] = useState<'low' | 'moderate'>('low');
  const [notes, setNotes] = useState('');
  const [overlapCandidate, setOverlapCandidate] = useState<ActivitySession | null>(null);

  // Auto-detection sensor state (real browser Geolocation + DeviceMotionEvent fallback)
  const [trackingEnabled, setTrackingEnabled] = useState(false);
  const [sensorNotice, setSensorNotice] = useState<string>(
    'Background native service runs on Android/iOS via Capacitor; in browser preview, Geolocation (accuracy <= 20m) & motion sensors run while open.'
  );
  const [liveSession, setLiveSession] = useState<ActiveAutoSessionState | null>(null);
  const [liveCadence, setLiveCadence] = useState(0);
  const [liveSpeedKmh, setLiveSpeedKmh] = useState(0);

  // Edit auto-session state
  const [editingSyncId, setEditingSyncId] = useState<string | null>(null);
  const [editType, setEditType] = useState<DetectedActivityType>('walking');
  const [editDuration, setEditDuration] = useState(15);
  const [editSteps, setEditSteps] = useState(1500);
  const [editDistanceKm, setEditDistanceKm] = useState(1.1);

  const samplesRef = useRef<RollingSample[]>([]);
  const lastCoordsRef = useRef<{ lat: number; lon: number } | null>(null);
  const liveRef = useRef<ActiveAutoSessionState | null>(null);
  const lastPeakMsRef = useRef<number>(0);

  const dayActivities = useMemo(
    () => activities.filter((a) => a.date === selectedDate),
    [activities, selectedDate]
  );

  const dayAutoSessions = useMemo(
    () => activitySessions.filter((s) => s.start_time.slice(0, 10) === selectedDate),
    [activitySessions, selectedDate]
  );

  const autoTotalsToday = useMemo(() => {
    return dayAutoSessions.reduce(
      (acc, s) => ({
        steps: acc.steps + s.steps,
        distanceKm: Number((acc.distanceKm + s.distance_km).toFixed(2)),
        calories: Math.round(acc.calories + s.calories_burned),
        minutes: acc.minutes + s.duration_minutes,
      }),
      { steps: 0, distanceKm: 0, calories: 0, minutes: 0 }
    );
  }, [dayAutoSessions]);

  // Weekly minutes (manual + auto sessions over last 7 days)
  const weeklyStats = useMemo(() => {
    const end = new Date(`${selectedDate}T12:00:00`);
    const start = new Date(end);
    start.setDate(end.getDate() - 6);
    const startIso = start.toISOString().slice(0, 10);

    const recentManual = activities.filter((a) => a.date >= startIso && a.date <= selectedDate);
    const recentAuto = activitySessions.filter((s) => {
      const d = s.start_time.slice(0, 10);
      return d >= startIso && d <= selectedDate;
    });

    return {
      minutes:
        recentManual.reduce((sum, a) => sum + a.duration_min, 0) +
        recentAuto.reduce((sum, s) => sum + s.duration_minutes, 0),
      calories: Math.round(
        recentManual.reduce((sum, a) => sum + a.calories_burned, 0) +
          recentAuto.reduce((sum, s) => sum + s.calories_burned, 0)
      ),
      steps:
        recentManual.reduce((sum, a) => sum + a.steps, 0) +
        recentAuto.reduce((sum, s) => sum + s.steps, 0),
    };
  }, [activities, activitySessions, selectedDate]);

  // Web Geolocation + Accelerometer live auto-detection loop
  useEffect(() => {
    if (!trackingEnabled) {
      if (liveRef.current && liveRef.current.isCommitted) {
        const finalized = buildFinalizedSession(liveRef.current, Date.now(), profile.current_weight_kg);
        onSaveAutoSession(finalized);
      }
      liveRef.current = null;
      setLiveSession(null);
      lastCoordsRef.current = null;
      return;
    }

    let watchId: number | null = null;
    const processSample = (stepsDelta: number, distanceMeters: number) => {
      const now = Date.now();
      samplesRef.current = [
        ...samplesRef.current.filter((s) => now - s.timestampMs <= 65_000),
        { timestampMs: now, stepsDelta, distanceMeters },
      ];

      const current = liveRef.current;
      const lastMove = stepsDelta > 0 || distanceMeters > 1.5 ? now : current?.lastMovementMs ?? now;
      const classified = classifyActivityWindow(samplesRef.current, now, lastMove);
      setLiveCadence(classified.cadenceSpm);
      setLiveSpeedKmh(Number(classified.speedKmh.toFixed(1)));

      if (classified.type !== 'stationary') {
        if (!current) {
          const next: ActiveAutoSessionState = {
            clientSyncId: crypto.randomUUID(),
            type: classified.type,
            startTimeMs: now,
            lastMovementMs: now,
            continuousMovementStartMs: now,
            steps: stepsDelta,
            distanceMeters,
            isCommitted: false,
          };
          liveRef.current = next;
          setLiveSession({ ...next });
        } else {
          const elapsedContinuous = now - (current.continuousMovementStartMs ?? now);
          const committed = current.isCommitted || elapsedContinuous >= 3 * 60_000;
          const updated: ActiveAutoSessionState = {
            ...current,
            type: classified.type,
            lastMovementMs: now,
            steps: current.steps + stepsDelta,
            distanceMeters: current.distanceMeters + distanceMeters,
            isCommitted: committed,
          };
          liveRef.current = updated;
          setLiveSession({ ...updated });
        }
      } else if (current) {
        // Close session if movement stops for > 2 minutes
        if (now - current.lastMovementMs >= 2 * 60_000) {
          if (current.isCommitted) {
            const finalized = buildFinalizedSession(current, current.lastMovementMs, profile.current_weight_kg);
            onSaveAutoSession(finalized);
          }
          liveRef.current = null;
          setLiveSession(null);
        }
      }
    };

    if ('geolocation' in navigator) {
      watchId = navigator.geolocation.watchPosition(
        (pos) => {
          // Reject noisy GPS points (> 20m accuracy) to prevent inflated distance
          if (pos.coords.accuracy > 20) return;
          const prev = lastCoordsRef.current;
          let dist = 0;
          if (prev) {
            dist = haversineMeters(prev.lat, prev.lon, pos.coords.latitude, pos.coords.longitude);
          }
          lastCoordsRef.current = { lat: pos.coords.latitude, lon: pos.coords.longitude };
          if (dist >= 1.5 && dist < 150) {
            const estSteps = Math.round(dist / 0.762);
            processSample(estSteps, dist);
          }
        },
        () => {
          setSensorNotice('GPS permission denied or unavailable; manual activity logging remains active.');
        },
        { enableHighAccuracy: true, maximumAge: 5000, timeout: 10000 }
      );
    } else {
      setSensorNotice('Geolocation not supported in this browser. Use Android Capacitor build for hardware step sensor.');
    }

    const handleMotion = (ev: DeviceMotionEvent) => {
      const acc = ev.accelerationIncludingGravity;
      if (!acc) return;
      const mag = Math.sqrt((acc.x || 0) ** 2 + (acc.y || 0) ** 2 + (acc.z || 0) ** 2);
      const now = Date.now();
      if (mag > 12.2 && now - lastPeakMsRef.current > 330) {
        lastPeakMsRef.current = now;
        processSample(1, 0.762);
      }
    };

    window.addEventListener('devicemotion', handleMotion);

    const idleInterval = setInterval(() => {
      if (liveRef.current) {
        processSample(0, 0);
      }
    }, 15_000);

    return () => {
      if (watchId !== null) navigator.geolocation.clearWatch(watchId);
      window.removeEventListener('devicemotion', handleMotion);
      clearInterval(idleInterval);
    };
  }, [trackingEnabled, profile.current_weight_kg, onSaveAutoSession]);

  const applyPreset = (preset: (typeof CONSERVATIVE_EXERCISES)[number]) => {
    setTitle(preset.title);
    setActivityType(preset.activity_type);
    setDurationMin(preset.default_min);
    setCaloriesBurned(Math.round(preset.default_min * preset.kcal_per_min));
    setSteps(preset.default_min * preset.steps_per_min);
    setDistanceKm(
      preset.activity_type === 'walking'
        ? Number((preset.default_min * 0.072).toFixed(1))
        : preset.activity_type === 'cycling'
        ? Number((preset.default_min * 0.25).toFixed(1))
        : 0
    );
    setImpactLevel(preset.impact_level);
    setNotes(preset.safetyNote);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;

    // Check overlap with today's auto-detected sessions if not already resolved
    if (dayAutoSessions.length > 0 && !overlapCandidate) {
      setOverlapCandidate(dayAutoSessions[0]);
      return;
    }

    onAddActivity({
      date: selectedDate,
      activity_type: activityType,
      title: title.trim(),
      duration_min: Math.max(1, durationMin),
      calories_burned: Math.max(0, caloriesBurned),
      distance_km: Math.max(0, distanceKm),
      steps: Math.max(0, steps),
      impact_level: impactLevel,
      notes: notes.trim(),
      client_sync_id: crypto.randomUUID(),
    });
    setNotes('');
    setOverlapCandidate(null);
  };

  const handleMergeOverlap = () => {
    if (!overlapCandidate) return;
    const mergedType: DetectedActivityType =
      activityType === 'running' || activityType === 'cycling' ? activityType : 'walking';
    const nextDist = Number((overlapCandidate.distance_km + distanceKm).toFixed(2));
    const nextSteps = overlapCandidate.steps + steps;
    const nextDur = overlapCandidate.duration_minutes + durationMin;
    onSaveAutoSession({
      ...overlapCandidate,
      type: mergedType,
      duration_minutes: nextDur,
      distance_km: nextDist,
      steps: nextSteps,
      calories_burned: calculateCaloriesBurned(mergedType, nextDist, nextSteps, profile.current_weight_kg),
    });
    setOverlapCandidate(null);
    setNotes('');
  };

  const startEditSession = (s: ActivitySession) => {
    setEditingSyncId(s.client_sync_id);
    setEditType(s.type);
    setEditDuration(s.duration_minutes);
    setEditSteps(s.steps);
    setEditDistanceKm(s.distance_km);
  };

  const saveEditSession = (original: ActivitySession) => {
    const kcal = calculateCaloriesBurned(editType, editDistanceKm, editSteps, profile.current_weight_kg);
    const pace = editDistanceKm > 0.05 ? Number((editDuration / editDistanceKm).toFixed(2)) : 0;
    onSaveAutoSession({
      ...original,
      type: editType,
      duration_minutes: Math.max(1, editDuration),
      steps: Math.max(0, editSteps),
      distance_km: Math.max(0, editDistanceKm),
      calories_burned: kcal,
      avg_pace_min_per_km: pace,
    });
    setEditingSyncId(null);
  };

  const weeklyPct = Math.min(100, Math.round((weeklyStats.minutes / Math.max(1, profile.weekly_activity_min)) * 100));

  return (
    <div className="space-y-6">
      {/* Background Tracking Status Banner */}
      <div
        className={`rounded-2xl border p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 ${
          trackingEnabled ? 'bg-teal-50 border-teal-200' : 'bg-white border-slate-200'
        }`}
      >
        <div className="flex items-start gap-3">
          <div
            className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
              trackingEnabled ? 'bg-teal-700 text-white' : 'bg-slate-100 text-slate-600'
            }`}
          >
            <Radio className="w-5 h-5" />
          </div>
          <div>
            <p className="text-sm font-semibold text-slate-900">
              {trackingEnabled ? 'Background tracking is ON' : 'Enable background tracking'}
            </p>
            <p className="text-xs text-slate-600">{sensorNotice}</p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setTrackingEnabled(!trackingEnabled)}
          className={`min-h-[44px] px-4 py-2 text-xs font-medium rounded-xl whitespace-nowrap shrink-0 transition-colors ${
            trackingEnabled
              ? 'bg-slate-900 text-white hover:bg-slate-800'
              : 'bg-teal-700 text-white hover:bg-teal-800'
          }`}
        >
          {trackingEnabled ? 'Pause Auto-Tracking' : 'Enable Auto-Tracking'}
        </button>
      </div>

      {/* Today's Auto-Tracked Activity Summary + Live Session Counter */}
      <section className="bg-white border border-slate-200 rounded-2xl p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <Activity className="w-5 h-5 text-teal-700" />
            <div>
              <h2 className="text-base font-semibold text-slate-900">Today&apos;s Auto-Tracked Activity</h2>
              <p className="text-xs text-slate-500">
                Rolling 60s window · Starts after 3 min movement, saves after 2 min stop · Weight {profile.current_weight_kg} kg
              </p>
            </div>
          </div>
          {liveSession && (
            <span className="text-xs font-mono tabular-nums font-semibold text-teal-700">
              Active {liveSession.type} · {liveCadence} spm · {liveSpeedKmh} km/h
            </span>
          )}
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
          {[
            {
              label: 'Auto Steps',
              val: (autoTotalsToday.steps + (liveSession?.steps || 0)).toLocaleString(),
            },
            {
              label: 'Auto Distance',
              val: `${(autoTotalsToday.distanceKm + (liveSession ? liveSession.distanceMeters / 1000 : 0)).toFixed(2)} km`,
            },
            {
              label: 'Active Minutes',
              val: `${autoTotalsToday.minutes + (liveSession ? Math.round((Date.now() - liveSession.startTimeMs) / 60000) : 0)} min`,
            },
            {
              label: 'Auto Calories',
              val: `${autoTotalsToday.calories} kcal`,
            },
          ].map((metric) => (
            <div key={metric.label} className="bg-slate-50 border border-slate-200 rounded-xl p-3.5">
              <p className="text-xs text-slate-500">{metric.label}</p>
              <p className="text-lg font-bold font-mono tabular-nums text-slate-900 mt-0.5">{metric.val}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Hero Movement Banner */}
      <section className="relative rounded-2xl overflow-hidden border border-slate-200 bg-slate-900">
        <div className="grid grid-cols-1 lg:grid-cols-12 items-stretch">
          <div className="lg:col-span-7 relative min-h-[200px] lg:min-h-[240px]">
            <img
              src={WALKING_IMAGE_URL}
              alt="Morning walking path along sunlit river promenade"
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-slate-950/85 via-slate-950/35 to-transparent flex flex-col justify-end p-6">
              <p className="text-xs font-medium text-teal-300">
                Joint-Safe Movement · Back &amp; Shoulder Aware
              </p>
              <h2 className="text-2xl font-bold text-white mt-1 text-balance">
                Low-Impact Walking &amp; Muscle-Preserving Activity
              </h2>
            </div>
          </div>

          <div className="lg:col-span-5 bg-white p-6 flex flex-col justify-between gap-4">
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <h3 className="text-base font-semibold text-slate-900">7-Day Activity Goal</h3>
                <span className="text-sm font-mono tabular-nums font-semibold text-teal-700">
                  {weeklyStats.minutes} / {profile.weekly_activity_min} min
                </span>
              </div>
              <div className="h-2.5 bg-slate-100 rounded-full overflow-hidden">
                <div className="h-full bg-teal-700 rounded-full" style={{ width: `${weeklyPct}%` }} />
              </div>
              <p className="text-xs text-slate-600 font-mono tabular-nums">
                7-day totals: {weeklyStats.calories} kcal burned · {weeklyStats.steps.toLocaleString()} steps
              </p>
            </div>

            <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 flex items-start gap-2.5 text-xs text-slate-700">
              <ShieldCheck className="w-4 h-4 text-teal-700 shrink-0 mt-0.5" />
              <p className="leading-relaxed">
                At 130 kg with back &amp; shoulder discomfort, avoid high-impact running, jumping, or overhead pressing until evaluated by a clinician or physiotherapist.
              </p>
            </div>
          </div>
        </div>
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Presets + Manual Logger Form */}
        <div className="lg:col-span-7 space-y-6">
          <section className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
            <h3 className="text-base font-semibold text-slate-900">Conservative Activity Presets</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {CONSERVATIVE_EXERCISES.map((preset) => (
                <button
                  key={preset.title}
                  type="button"
                  onClick={() => applyPreset(preset)}
                  className="text-left p-3.5 border border-slate-200 hover:border-teal-700 hover:bg-teal-50/40 rounded-xl transition-colors space-y-1"
                >
                  <p className="text-sm font-medium text-slate-900">{preset.title}</p>
                  <p className="text-xs font-mono tabular-nums text-slate-500">
                    {preset.default_min} min · ~{Math.round(preset.default_min * preset.kcal_per_min)} kcal · {preset.impact_level} impact
                  </p>
                  <p className="text-xs text-slate-600 line-clamp-2">{preset.safetyNote}</p>
                </button>
              ))}
            </div>
          </section>

          <section className="bg-white border border-slate-200 rounded-2xl p-6">
            <h3 className="text-base font-semibold text-slate-900 mb-4">
              Log Activity for {selectedDate}
            </h3>

            {overlapCandidate && (
              <div className="mb-4 p-4 rounded-xl bg-amber-50 border border-amber-200 space-y-3">
                <p className="text-xs text-amber-900 font-medium">
                  Auto-detected {overlapCandidate.type} session ({overlapCandidate.duration_minutes} min, {overlapCandidate.steps} steps) already exists for {selectedDate}.
                </p>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={handleMergeOverlap}
                    className="min-h-[36px] px-3 py-1.5 bg-slate-900 text-white text-xs font-medium rounded-lg"
                  >
                    Merge with Auto Session
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onAddActivity({
                        date: selectedDate,
                        activity_type: activityType,
                        title: title.trim(),
                        duration_min: Math.max(1, durationMin),
                        calories_burned: Math.max(0, caloriesBurned),
                        distance_km: Math.max(0, distanceKm),
                        steps: Math.max(0, steps),
                        impact_level: impactLevel,
                        notes: notes.trim(),
                        client_sync_id: crypto.randomUUID(),
                      });
                      setOverlapCandidate(null);
                      setNotes('');
                    }}
                    className="min-h-[36px] px-3 py-1.5 border border-slate-300 bg-white text-slate-800 text-xs font-medium rounded-lg"
                  >
                    Save Separately
                  </button>
                  <button
                    type="button"
                    onClick={() => setOverlapCandidate(null)}
                    className="min-h-[36px] px-3 py-1.5 text-xs text-slate-600"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-700 mb-1">Activity Name</label>
                  <input
                    type="text"
                    required
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    className="w-full min-h-[44px] px-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-xl"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Category</label>
                  <select
                    value={activityType}
                    onChange={(e) => setActivityType(e.target.value)}
                    className="w-full min-h-[44px] px-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-xl"
                  >
                    <option value="walking">Walking</option>
                    <option value="cycling">Stationary Bike</option>
                    <option value="strength">Low-Impact Strength</option>
                    <option value="yoga">Mobility / Yoga</option>
                    <option value="running">Light Jog / Intervals</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Duration (min)</label>
                  <input
                    type="number"
                    min={1}
                    max={480}
                    value={durationMin}
                    onChange={(e) => setDurationMin(Number(e.target.value))}
                    className="w-full min-h-[44px] px-3 text-sm font-mono tabular-nums bg-slate-50 border border-slate-200 rounded-xl"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Burned (kcal)</label>
                  <input
                    type="number"
                    min={0}
                    value={caloriesBurned}
                    onChange={(e) => setCaloriesBurned(Number(e.target.value))}
                    className="w-full min-h-[44px] px-3 text-sm font-mono tabular-nums bg-slate-50 border border-slate-200 rounded-xl"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Distance (km)</label>
                  <input
                    type="number"
                    min={0}
                    step="0.1"
                    value={distanceKm}
                    onChange={(e) => setDistanceKm(Number(e.target.value))}
                    className="w-full min-h-[44px] px-3 text-sm font-mono tabular-nums bg-slate-50 border border-slate-200 rounded-xl"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Steps</label>
                  <input
                    type="number"
                    min={0}
                    value={steps}
                    onChange={(e) => setSteps(Number(e.target.value))}
                    className="w-full min-h-[44px] px-3 text-sm font-mono tabular-nums bg-slate-50 border border-slate-200 rounded-xl"
                  />
                </div>
              </div>

              <input
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="How did back & shoulder feel? (Optional note)"
                className="w-full min-h-[44px] px-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-xl"
              />

              <button
                type="submit"
                className="w-full sm:w-auto min-h-[44px] px-5 py-2 bg-teal-700 hover:bg-teal-800 text-white text-sm font-medium rounded-xl flex items-center justify-center gap-2 transition-colors"
              >
                <Plus className="w-4 h-4" />
                Save Activity Log
              </button>
            </form>
          </section>
        </div>

        {/* Right: Auto-Detected Timeline + Manual History */}
        <div className="lg:col-span-5 space-y-6">
          <section className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
              <h3 className="text-base font-semibold text-slate-900">Auto-Detected Sessions ({selectedDate})</h3>
              <span className="text-xs font-mono tabular-nums text-slate-600">{dayAutoSessions.length} sessions</span>
            </div>

            {dayAutoSessions.length === 0 ? (
              <div className="p-5 text-xs text-slate-500 leading-relaxed">
                No auto-detected sessions saved for {selectedDate} yet. Sessions appear automatically after 3+ minutes of continuous movement.
              </div>
            ) : (
              <ul className="divide-y divide-slate-100">
                {dayAutoSessions.map((sess) => {
                  const isEditing = editingSyncId === sess.client_sync_id;
                  return (
                    <li key={sess.client_sync_id} className="p-4 space-y-3">
                      {isEditing ? (
                        <div className="space-y-3">
                          <div className="grid grid-cols-2 gap-2">
                            <select
                              value={editType}
                              onChange={(e) => setEditType(e.target.value as DetectedActivityType)}
                              className="min-h-[40px] px-2.5 text-xs bg-slate-50 border border-slate-200 rounded-lg"
                            >
                              <option value="walking">Walking</option>
                              <option value="running">Running</option>
                              <option value="cycling">Cycling</option>
                            </select>
                            <input
                              type="number"
                              value={editDuration}
                              onChange={(e) => setEditDuration(Number(e.target.value))}
                              placeholder="Min"
                              className="min-h-[40px] px-2.5 text-xs font-mono tabular-nums bg-slate-50 border border-slate-200 rounded-lg"
                            />
                            <input
                              type="number"
                              value={editSteps}
                              onChange={(e) => setEditSteps(Number(e.target.value))}
                              placeholder="Steps"
                              className="min-h-[40px] px-2.5 text-xs font-mono tabular-nums bg-slate-50 border border-slate-200 rounded-lg"
                            />
                            <input
                              type="number"
                              step="0.1"
                              value={editDistanceKm}
                              onChange={(e) => setEditDistanceKm(Number(e.target.value))}
                              placeholder="km"
                              className="min-h-[40px] px-2.5 text-xs font-mono tabular-nums bg-slate-50 border border-slate-200 rounded-lg"
                            />
                          </div>
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => saveEditSession(sess)}
                              className="min-h-[36px] px-3 bg-teal-700 text-white text-xs font-medium rounded-lg"
                            >
                              Save
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingSyncId(null)}
                              className="min-h-[36px] px-3 text-xs text-slate-600"
                            >
                              Cancel
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div className="flex items-center justify-between gap-3">
                          <div className="min-w-0">
                            <p className="text-sm font-medium text-slate-900 capitalize">
                              {sess.type} · {sess.source}
                            </p>
                            <p className="text-xs font-mono tabular-nums text-slate-500">
                              {sess.start_time.slice(11, 16)}–{sess.end_time.slice(11, 16)} · {sess.duration_minutes} min ·{' '}
                              {sess.steps.toLocaleString()} steps · {sess.distance_km} km · {Math.round(sess.calories_burned)} kcal
                            </p>
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() => startEditSession(sess)}
                              aria-label="Edit session"
                              className="min-h-[40px] min-w-[40px] flex items-center justify-center text-slate-400 hover:text-teal-700 rounded-xl hover:bg-slate-50"
                            >
                              <Edit3 className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => onDeleteAutoSession(sess.client_sync_id)}
                              aria-label="Delete session"
                              className="min-h-[40px] min-w-[40px] flex items-center justify-center text-slate-400 hover:text-rose-600 rounded-xl hover:bg-rose-50"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          <section className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
              <h3 className="text-base font-semibold text-slate-900">Manual Activity History ({selectedDate})</h3>
              <span className="text-xs font-mono tabular-nums text-slate-600">
                {dayActivities.reduce((s, a) => s + a.calories_burned, 0)} kcal
              </span>
            </div>

            {dayActivities.length === 0 ? (
              <div className="p-5 text-xs text-slate-500">
                No manual activities logged on {selectedDate}. Tap any preset on the left to quick-fill a joint-safe session.
              </div>
            ) : (
              <ul className="divide-y divide-slate-100">
                {dayActivities.map((act) => (
                  <li key={act.client_sync_id} className="p-4 flex items-center justify-between gap-3">
                    <div className="flex items-start gap-3 min-w-0">
                      <div className="w-9 h-9 rounded-xl bg-slate-100 text-teal-700 flex items-center justify-center shrink-0">
                        <Footprints className="w-4 h-4" />
                      </div>
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-slate-900 truncate">{act.title}</p>
                        <p className="text-xs font-mono tabular-nums text-slate-500">
                          {act.duration_min} min · {act.calories_burned} kcal
                          {act.distance_km > 0 ? ` · ${act.distance_km} km` : ''}
                          {act.steps > 0 ? ` · ${act.steps.toLocaleString()} steps` : ''}
                        </p>
                        {act.notes && <p className="text-xs text-slate-500 mt-0.5 truncate">{act.notes}</p>}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => onDeleteActivity(act.client_sync_id)}
                      aria-label={`Delete ${act.title}`}
                      className="min-h-[44px] min-w-[44px] flex items-center justify-center text-slate-400 hover:text-rose-600 rounded-xl hover:bg-rose-50 shrink-0"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      </div>
    </div>
  );
};
