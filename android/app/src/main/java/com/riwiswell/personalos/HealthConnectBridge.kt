package com.riwiswell.personalos

import android.webkit.JavascriptInterface
import android.webkit.WebView
import androidx.activity.ComponentActivity
import androidx.activity.result.ActivityResultLauncher
import androidx.lifecycle.lifecycleScope
import androidx.health.connect.client.HealthConnectClient
import androidx.health.connect.client.PermissionController
import androidx.health.connect.client.permission.HealthPermission
import androidx.health.connect.client.records.ExerciseSessionRecord
import androidx.health.connect.client.records.ExerciseSessionRecord.Companion.EXERCISE_TYPE_BIKING
import androidx.health.connect.client.records.ExerciseSessionRecord.Companion.EXERCISE_TYPE_BIKING_STATIONARY
import androidx.health.connect.client.records.ExerciseSessionRecord.Companion.EXERCISE_TYPE_RUNNING
import androidx.health.connect.client.records.ExerciseSessionRecord.Companion.EXERCISE_TYPE_WALKING
import androidx.health.connect.client.records.ExerciseSessionRecord.Companion.EXERCISE_TYPE_SWIMMING_POOL
import androidx.health.connect.client.records.ExerciseSessionRecord.Companion.EXERCISE_TYPE_SWIMMING_OPEN_WATER
import androidx.health.connect.client.records.ExerciseSessionRecord.Companion.EXERCISE_TYPE_STRENGTH_TRAINING
import androidx.health.connect.client.request.ReadRecordsRequest
import androidx.health.connect.client.time.TimeRangeFilter
import kotlinx.coroutines.launch
import org.json.JSONArray
import org.json.JSONObject
import java.time.Duration
import java.time.Instant
import java.time.ZoneId

/**
 * Narrow, read-only bridge between the trusted POS WebView and Health Connect.
 * Only the main POS origin is loaded in this WebView; no arbitrary URL is
 * allowed to access this JavaScript interface.
 */
class HealthConnectBridge(
    private val activity: ComponentActivity,
    private val webView: WebView
) {
    @Volatile
    private var trustedOrigin = false

    fun setTrustedOrigin(trusted: Boolean) {
        trustedOrigin = trusted
    }

    private fun rejectUntrustedOrigin(callbackId: String): Boolean {
        if (trustedOrigin) return false
        send(callbackId, JSONObject()
            .put("available", false)
            .put("connected", false)
            .put("error", "Por seguridad, Health Connect solo está disponible desde la página oficial de POS."))
        return true
    }

    private val requiredPermissions = setOf(
        HealthPermission.getReadPermission(ExerciseSessionRecord::class)
    )
    private var pendingPermissionCallback: String? = null
    private val permissionLauncher: ActivityResultLauncher<Set<String>> =
        activity.registerForActivityResult(
            PermissionController.createRequestPermissionResultContract()
        ) { granted ->
            val callbackId = pendingPermissionCallback
            pendingPermissionCallback = null
            if (callbackId != null) {
                activity.lifecycleScope.launch {
                    val client = healthClientOrNull()
                    val current = if (client != null) client.permissionController.getGrantedPermissions() else emptySet()
                    send(callbackId, statusPayload(client != null, current))
                }
            }
        }

    @JavascriptInterface
    fun getStatus(callbackId: String) {
        if (rejectUntrustedOrigin(callbackId)) return
        activity.lifecycleScope.launch {
            try {
                val client = healthClientOrNull()
                val granted = if (client != null) client.permissionController.getGrantedPermissions() else emptySet()
                send(callbackId, statusPayload(client != null, granted))
            } catch (error: Exception) {
                send(callbackId, JSONObject().put("available", false).put("connected", false)
                    .put("error", error.message ?: "No se pudo consultar Health Connect."))
            }
        }
    }

    @JavascriptInterface
    fun connect(callbackId: String) {
        if (rejectUntrustedOrigin(callbackId)) return
        activity.runOnUiThread {
            try {
                val availability = HealthConnectClient.getSdkStatus(activity)
                if (availability != HealthConnectClient.SDK_AVAILABLE) {
                    send(callbackId, JSONObject()
                        .put("available", false)
                        .put("connected", false)
                        .put("error", "Health Connect no está disponible en este teléfono. Actualiza o instala Health Connect desde Google Play."))
                    return@runOnUiThread
                }
                pendingPermissionCallback = callbackId
                permissionLauncher.launch(requiredPermissions)
            } catch (error: Exception) {
                pendingPermissionCallback = null
                send(callbackId, JSONObject().put("available", false).put("connected", false)
                    .put("error", error.message ?: "No se pudo solicitar el permiso."))
            }
        }
    }

    @JavascriptInterface
    fun readActivities(callbackId: String, days: Int) {
        if (rejectUntrustedOrigin(callbackId)) return
        activity.lifecycleScope.launch {
            try {
                val client = healthClientOrNull()
                if (client == null) {
                    send(callbackId, JSONObject().put("available", false).put("connected", false)
                        .put("error", "Health Connect no está disponible en este teléfono."))
                    return@launch
                }
                val granted = client.permissionController.getGrantedPermissions()
                if (!requiredPermissions.all { granted.contains(it) }) {
                    send(callbackId, JSONObject().put("available", true).put("connected", false)
                        .put("error", "Personal OS todavía no tiene permiso para leer los entrenamientos."))
                    return@launch
                }
                send(callbackId, readRecentActivities(client, days.coerceIn(1, 365)))
            } catch (error: Exception) {
                send(callbackId, JSONObject().put("available", false).put("connected", false)
                    .put("error", error.message ?: "No se pudieron leer los entrenamientos."))
            }
        }
    }

    private fun healthClientOrNull(): HealthConnectClient? {
        if (HealthConnectClient.getSdkStatus(activity) != HealthConnectClient.SDK_AVAILABLE) return null
        return HealthConnectClient.getOrCreate(activity)
    }

    private fun statusPayload(available: Boolean, granted: Set<String>): JSONObject {
        val connected = available && requiredPermissions.all { granted.contains(it) }
        return JSONObject()
            .put("available", available)
            .put("connected", connected)
            .put("permission_granted", connected)
            .put("source_packages", JSONArray())
    }

    private suspend fun readRecentActivities(client: HealthConnectClient, days: Int): JSONObject {
        val start = Instant.now().minus(Duration.ofDays(days.toLong()))
        val response = client.readRecords(
            ReadRecordsRequest(
                recordType = ExerciseSessionRecord::class,
                timeRangeFilter = TimeRangeFilter.after(start),
                ascendingOrder = false,
                pageSize = 1000
            )
        )
        val activities = JSONArray()
        val packages = linkedSetOf<String>()
        val zone = ZoneId.systemDefault()
        for (record in response.records) {
            val sourcePackage = record.metadata.dataOrigin.packageName
            if (sourcePackage.isNotBlank()) packages.add(sourcePackage)
            val localStart = record.startTime.atZone(zone)
            val duration = Duration.between(record.startTime, record.endTime).toMinutes().coerceAtLeast(0)
            val type = when (record.exerciseType) {
                EXERCISE_TYPE_BIKING, EXERCISE_TYPE_BIKING_STATIONARY -> "cycling"
                EXERCISE_TYPE_RUNNING -> "running"
                EXERCISE_TYPE_WALKING -> "walking"
                EXERCISE_TYPE_SWIMMING_POOL, EXERCISE_TYPE_SWIMMING_OPEN_WATER -> "swimming"
                EXERCISE_TYPE_STRENGTH_TRAINING -> "strength"
                else -> "other"
            }
            activities.put(
                JSONObject()
                    .put("id", record.metadata.id)
                    .put("source_package", sourcePackage)
                    .put("activity_date", localStart.toLocalDate().toString())
                    .put("activity_time", localStart.toLocalTime().withNano(0).toString())
                    .put("sport_type", type)
                    .put("activity_name", record.title?.takeIf { it.isNotBlank() } ?: "Entrenamiento")
                    .put("duration_minutes", duration)
            )
        }
        return JSONObject()
            .put("available", true)
            .put("connected", true)
            .put("permission_granted", true)
            .put("activities", activities)
            .put("source_packages", JSONArray(packages.toList()))
            .put("days", days)
    }

    private fun send(callbackId: String, payload: JSONObject) {
        val callback = JSONObject.quote(callbackId)
        val value = JSONObject.quote(payload.toString())
        webView.post {
            webView.evaluateJavascript(
                "window.__posNativeResolve && window.__posNativeResolve($callback,$value);",
                null
            )
        }
    }
}
