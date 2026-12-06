package com.mizanhealth.tracker

import android.annotation.SuppressLint
import android.app.*
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.hardware.Sensor
import android.hardware.SensorEvent
import android.hardware.SensorEventListener
import android.hardware.SensorManager
import android.location.Location
import android.os.Build
import android.os.IBinder
import android.os.Looper
import androidx.core.app.NotificationCompat
import com.google.android.gms.location.*
import org.json.JSONArray
import org.json.JSONObject
import java.util.UUID
import kotlin.math.roundToInt

class ActivityTrackingService : Service(), SensorEventListener {

    companion object {
        const val CHANNEL_ID = "mizan_activity_tracking"
        const val NOTIFICATION_ID = 4102
        const val ACTION_BROADCAST = "com.mizanhealth.tracker.ACTIVITY_UPDATE"
        const val PREFS_NAME = "mizan_tracking_state"
    }

    private lateinit var sensorManager: SensorManager
    private var stepSensor: Sensor? = null
    private lateinit var fusedLocationClient: FusedLocationProviderClient
    private lateinit var locationCallback: LocationCallback

    private var lastHardwareSteps: Int = -1
    private var lastLocation: Location? = null

    // Rolling 60-second window entries: (timestampMs, stepsDelta, meters)
    private data class Sample(val ts: Long, val steps: Int, val meters: Double)
    private val rollingWindow = ArrayDeque<Sample>()

    // Active session checkpoint state (persisted to SharedPreferences to survive reboot/kill)
    private var activeSessionId: String? = null
    private var activeType: String = "walking"
    private var sessionStartMs: Long = 0L
    private var lastMovementMs: Long = 0L
    private var sessionSteps: Int = 0
    private var sessionMeters: Double = 0.0
    private var sessionCommitted: Boolean = false

    override fun onCreate() {
        super.onCreate()
        createNotificationChannel()
        startForeground(NOTIFICATION_ID, buildNotification("Tracking your activity..."))

        restoreCheckpoint()
        sensorManager = getSystemService(Context.SENSOR_SERVICE) as SensorManager
        stepSensor = sensorManager.getDefaultSensor(Sensor.TYPE_STEP_COUNTER)
        stepSensor?.let {
            sensorManager.registerListener(this, it, SensorManager.SENSOR_DELAY_NORMAL)
        }

        fusedLocationClient = LocationServices.getFusedLocationProviderClient(this)
        startLocationUpdates()
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            .edit().putBoolean("tracking_enabled", true).apply()
        // START_STICKY ensures Android restarts the service if killed under memory pressure
        return START_STICKY
    }

    @SuppressLint("MissingPermission")
    private fun startLocationUpdates() {
        val req = LocationRequest.Builder(Priority.PRIORITY_BALANCED_POWER_ACCURACY, 10_000L)
            .setMinUpdateIntervalMillis(5_000L)
            .setMinUpdateDistanceMeters(5f)
            .build()

        locationCallback = object : LocationCallback() {
            override fun onLocationResult(result: LocationResult) {
                for (loc in result.locations) {
                    // Reject noisy GPS readings (> 20m accuracy)
                    if (loc.hasAccuracy() && loc.accuracy > 20f) continue
                    var meters = 0.0
                    lastLocation?.let { prev ->
                        val d = prev.distanceTo(loc).toDouble()
                        if (d in 1.5..150.0) meters = d
                    }
                    lastLocation = loc
                    // If hardware step sensor is unavailable, estimate steps from GPS distance
                    val estSteps = if (stepSensor == null && meters > 1.5) (meters / 0.762).roundToInt() else 0
                    if (meters > 1.5 || estSteps > 0) {
                        recordSample(estSteps, meters)
                    }
                }
            }
        }
        fusedLocationClient.requestLocationUpdates(req, locationCallback, Looper.getMainLooper())
    }

    override fun onSensorChanged(event: SensorEvent?) {
        if (event?.sensor?.type != Sensor.TYPE_STEP_COUNTER) return
        val totalSinceBoot = event.values[0].toInt()
        if (lastHardwareSteps < 0 || totalSinceBoot < lastHardwareSteps) {
            lastHardwareSteps = totalSinceBoot
            return
        }
        val delta = totalSinceBoot - lastHardwareSteps
        lastHardwareSteps = totalSinceBoot
        if (delta > 0) {
            recordSample(delta, delta * 0.762)
        }
    }

    override fun onAccuracyChanged(sensor: Sensor?, accuracy: Int) {}

    private fun recordSample(stepsDelta: Int, meters: Double) {
        val now = System.currentTimeMillis()
        rollingWindow.addLast(Sample(now, stepsDelta, meters))
        while (rollingWindow.isNotEmpty() && now - rollingWindow.first().ts > 60_000L) {
            rollingWindow.removeFirst()
        }

        val steps60s = rollingWindow.sumOf { it.steps }
        val meters60s = rollingWindow.sumOf { it.meters }
        val speedKmh = (meters60s / 1000.0) * 60.0

        val detected = when {
            now - lastMovementMs > 5 * 60_000L && activeSessionId == null -> "stationary"
            speedKmh in 15.0..30.0 && steps60s < 45 -> "cycling"
            steps60s > 120 || speedKmh in 7.0..15.0 -> "running"
            steps60s in 60..120 || (speedKmh >= 1.8 && speedKmh < 7.0) -> "walking"
            else -> "stationary"
        }

        if (detected != "stationary") {
            if (activeSessionId == null) {
                activeSessionId = UUID.randomUUID().toString()
                activeType = detected
                sessionStartMs = now
                lastMovementMs = now
                sessionSteps = stepsDelta
                sessionMeters = meters
                sessionCommitted = false
            } else {
                activeType = detected
                lastMovementMs = now
                sessionSteps += stepsDelta
                sessionMeters += meters
                // Require > 3 minutes continuous movement before committing session
                if (now - sessionStartMs >= 3 * 60_000L) {
                    sessionCommitted = true
                }
            }
            saveCheckpoint()
        } else if (activeSessionId != null && now - lastMovementMs >= 2 * 60_000L) {
            // Movement stopped > 2 minutes -> finalize and buffer session for Capacitor SQLite
            if (sessionCommitted) {
                bufferCompletedSession()
            }
            clearCheckpoint()
        }

        val broadcast = Intent(ACTION_BROADCAST).apply {
            putExtra("hardwareSteps", lastHardwareSteps.coerceAtLeast(0))
            putExtra("cadenceSpm", steps60s)
            putExtra("speedKmh", speedKmh)
            putExtra("detectedType", detected)
            putExtra("activeSessionSteps", sessionSteps)
            putExtra("activeSessionDistanceKm", sessionMeters / 1000.0)
            putExtra("activeSessionDurationSec", if (activeSessionId != null) ((now - sessionStartMs) / 1000).toInt() else 0)
            putExtra("isSessionActive", activeSessionId != null)
        }
        sendBroadcast(broadcast)
    }

    private fun bufferCompletedSession() {
        val prefs = getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        val arr = JSONArray(prefs.getString("buffered_sessions", "[]"))
        val obj = JSONObject().apply {
            put("clientSyncId", activeSessionId)
            put("type", activeType)
            put("startTimeMs", sessionStartMs)
            put("endTimeMs", lastMovementMs)
            put("steps", sessionSteps)
            put("distanceKm", sessionMeters / 1000.0)
        }
        arr.put(obj)
        prefs.edit().putString("buffered_sessions", arr.toString()).apply()
    }

    private fun saveCheckpoint() {
        getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE).edit().apply {
            putString("ckpt_id", activeSessionId)
            putString("ckpt_type", activeType)
            putLong("ckpt_start", sessionStartMs)
            putLong("ckpt_last_move", lastMovementMs)
            putInt("ckpt_steps", sessionSteps)
            putFloat("ckpt_meters", sessionMeters.toFloat())
            putBoolean("ckpt_committed", sessionCommitted)
            apply()
        }
    }

    private fun restoreCheckpoint() {
        val prefs = getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        val id = prefs.getString("ckpt_id", null) ?: return
        activeSessionId = id
        activeType = prefs.getString("ckpt_type", "walking") ?: "walking"
        sessionStartMs = prefs.getLong("ckpt_start", System.currentTimeMillis())
        lastMovementMs = prefs.getLong("ckpt_last_move", System.currentTimeMillis())
        sessionSteps = prefs.getInt("ckpt_steps", 0)
        sessionMeters = prefs.getFloat("ckpt_meters", 0f).toDouble()
        sessionCommitted = prefs.getBoolean("ckpt_committed", false)
    }

    private fun clearCheckpoint() {
        activeSessionId = null
        sessionSteps = 0
        sessionMeters = 0.0
        sessionCommitted = false
        getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE).edit()
            .remove("ckpt_id").remove("ckpt_start").apply()
    }

    private fun createNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val ch = NotificationChannel(CHANNEL_ID, "Activity Tracking", NotificationManager.IMPORTANCE_LOW)
            getSystemService(NotificationManager::class.java).createNotificationChannel(ch)
        }
    }

    private fun buildNotification(text: String): Notification {
        return NotificationCompat.Builder(this, CHANNEL_ID)
            .setContentTitle("Mizan Health")
            .setContentText(text)
            .setSmallIcon(android.R.drawable.ic_menu_mylocation)
            .setOngoing(true)
            .build()
    }

    override fun onDestroy() {
        sensorManager.unregisterListener(this)
        fusedLocationClient.removeLocationUpdates(locationCallback)
        super.onDestroy()
    }

    override fun onBind(intent: Intent?): IBinder? = null
}

class BootCompletedReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action == Intent.ACTION_BOOT_COMPLETED) {
            val prefs = context.getSharedPreferences(ActivityTrackingService.PREFS_NAME, Context.MODE_PRIVATE)
            if (prefs.getBoolean("tracking_enabled", false)) {
                val svc = Intent(context, ActivityTrackingService::class.java)
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    context.startForegroundService(svc)
                } else {
                    context.startService(svc)
                }
            }
        }
    }
}
