package com.mizanhealth.tracker

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.net.Uri
import android.os.Build
import android.os.PowerManager
import android.provider.Settings
import com.getcapacitor.*
import com.getcapacitor.annotation.CapacitorPlugin
import org.json.JSONArray

@CapacitorPlugin(name = "ActivityTracking")
class ActivityTrackingPlugin : Plugin() {

    private val receiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context?, intent: Intent?) {
            if (intent?.action != ActivityTrackingService.ACTION_BROADCAST) return
            val data = JSObject().apply {
                put("hardwareSteps", intent.getIntExtra("hardwareSteps", 0))
                put("cadenceSpm", intent.getIntExtra("cadenceSpm", 0))
                put("speedKmh", intent.getDoubleExtra("speedKmh", 0.0))
                put("detectedType", intent.getStringExtra("detectedType") ?: "stationary")
                put("activeSessionSteps", intent.getIntExtra("activeSessionSteps", 0))
                put("activeSessionDistanceKm", intent.getDoubleExtra("activeSessionDistanceKm", 0.0))
                put("activeSessionDurationSec", intent.getIntExtra("activeSessionDurationSec", 0))
                put("isSessionActive", intent.getBooleanExtra("isSessionActive", false))
            }
            notifyListeners("activityUpdate", data)
        }
    }

    override fun load() {
        val filter = IntentFilter(ActivityTrackingService.ACTION_BROADCAST)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            context.registerReceiver(receiver, filter, Context.RECEIVER_NOT_EXPORTED)
        } else {
            context.registerReceiver(receiver, filter)
        }
    }

    @PluginMethod
    fun startForegroundTracking(call: PluginCall) {
        val intent = Intent(context, ActivityTrackingService::class.java)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            context.startForegroundService(intent)
        } else {
            context.startService(intent)
        }
        call.resolve(JSObject().put("started", true))
    }

    @PluginMethod
    fun stopForegroundTracking(call: PluginCall) {
        context.getSharedPreferences(ActivityTrackingService.PREFS_NAME, Context.MODE_PRIVATE)
            .edit().putBoolean("tracking_enabled", false).apply()
        context.stopService(Intent(context, ActivityTrackingService::class.java))
        call.resolve(JSObject().put("stopped", true))
    }

    @PluginMethod
    fun requestBatteryOptimizationExemption(call: PluginCall) {
        val pm = context.getSystemService(Context.POWER_SERVICE) as PowerManager
        if (!pm.isIgnoringBatteryOptimizations(context.packageName)) {
            val intent = Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS).apply {
                data = Uri.parse("package:${context.packageName}")
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            context.startActivity(intent)
        }
        call.resolve(JSObject().put("requested", true))
    }

    @PluginMethod
    fun drainBufferedSessions(call: PluginCall) {
        val prefs = context.getSharedPreferences(ActivityTrackingService.PREFS_NAME, Context.MODE_PRIVATE)
        val raw = prefs.getString("buffered_sessions", "[]") ?: "[]"
        prefs.edit().putString("buffered_sessions", "[]").apply()
        call.resolve(JSObject().put("sessions", JSArray(raw)))
    }
}
