import { ActivitySession, DetectedActivityType } from '../types';

export interface RollingSample {
  timestampMs: number;
  stepsDelta: number;
  distanceMeters: number;
}

export interface ActiveAutoSessionState {
  clientSyncId: string;
  type: DetectedActivityType;
  startTimeMs: number;
  lastMovementMs: number;
  continuousMovementStartMs: number | null;
  steps: number;
  distanceMeters: number;
  isCommitted: boolean; // True once continuous movement exceeds 3 minutes
}

export function haversineMeters(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371000;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function classifyActivityWindow(
  samples: RollingSample[],
  nowMs: number,
  lastMovementMs: number
): { type: DetectedActivityType; cadenceSpm: number; speedKmh: number } {
  const cutoff = nowMs - 60_000;
  const windowSamples = samples.filter((s) => s.timestampMs >= cutoff);
  const steps60s = windowSamples.reduce((sum, s) => sum + s.stepsDelta, 0);
  const meters60s = windowSamples.reduce((sum, s) => sum + s.distanceMeters, 0);

  const speedKmh = (meters60s / 1000) * 60;
  const cadenceSpm = steps60s;

  if (nowMs - lastMovementMs > 5 * 60_000) {
    return { type: 'stationary', cadenceSpm: 0, speedKmh: 0 };
  }
  if (speedKmh >= 15 && speedKmh <= 30 && cadenceSpm < 45) {
    return { type: 'cycling', cadenceSpm, speedKmh };
  }
  if (cadenceSpm > 120 || (speedKmh >= 7 && speedKmh <= 15)) {
    return { type: 'running', cadenceSpm, speedKmh };
  }
  if ((cadenceSpm >= 60 && cadenceSpm <= 120) || (speedKmh >= 1.8 && speedKmh < 7)) {
    return { type: 'walking', cadenceSpm, speedKmh };
  }
  return { type: 'stationary', cadenceSpm, speedKmh };
}

export function calculateCaloriesBurned(
  type: DetectedActivityType,
  distanceKm: number,
  steps: number,
  weightKg: number
): number {
  const effectiveKm = distanceKm > 0.05 ? distanceKm : (steps * 0.762) / 1000;
  const factor = type === 'running' ? 1.0 : type === 'cycling' ? 0.35 : 0.5;
  return Math.round(effectiveKm * Math.max(30, weightKg) * factor);
}

export function buildFinalizedSession(
  state: ActiveAutoSessionState,
  endTimeMs: number,
  weightKg: number
): ActivitySession {
  const durationMinutes = Math.max(3, Math.round((endTimeMs - state.startTimeMs) / 60_000));
  const rawKm = state.distanceMeters / 1000;
  const distanceKm = Number((rawKm > 0.05 ? rawKm : (state.steps * 0.762) / 1000).toFixed(2));
  const caloriesBurned = calculateCaloriesBurned(state.type, distanceKm, state.steps, weightKg);
  const avgPace = distanceKm > 0.05 ? Number((durationMinutes / distanceKm).toFixed(2)) : 0;

  return {
    id: Date.now(),
    type: state.type,
    start_time: new Date(state.startTimeMs).toISOString(),
    end_time: new Date(endTimeMs).toISOString(),
    duration_minutes: durationMinutes,
    steps: Math.round(state.steps),
    distance_km: distanceKm,
    calories_burned: caloriesBurned,
    avg_pace_min_per_km: avgPace,
    source: 'auto',
    client_sync_id: state.clientSyncId,
    synced_at: null,
  };
}
