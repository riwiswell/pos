package com.riwiswell.personalos
import android.content.Intent
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.result.contract.ActivityResultContracts
import androidx.lifecycle.lifecycleScope
import androidx.health.connect.client.HealthConnectClient
import androidx.health.connect.client.PermissionController
import androidx.health.connect.client.permission.HealthPermission
import androidx.health.connect.client.records.DistanceRecord
import androidx.health.connect.client.records.ExerciseSessionRecord
import androidx.health.connect.client.records.TotalCaloriesBurnedRecord
import androidx.health.connect.client.records.Record
import androidx.health.connect.client.request.ReadRecordsRequest
import androidx.health.connect.client.time.TimeRangeFilter
import kotlinx.coroutines.launch
import org.json.JSONArray
import org.json.JSONObject
import java.time.Instant
import java.time.ZoneId
import java.time.Duration
import kotlin.reflect.KClass

class HealthConnectActivity : ComponentActivity() {
    private val exercisePermission = HealthPermission.getReadPermission(ExerciseSessionRecord::class)
    private val distancePermission = HealthPermission.getReadPermission(DistanceRecord::class)
    private val caloriesPermission = HealthPermission.getReadPermission(TotalCaloriesBurnedRecord::class)
    private val permissions = setOf(exercisePermission, distancePermission, caloriesPermission)
    private lateinit var client: HealthConnectClient
    private var grantedPermissions: Set<String> = emptySet()
    private val permissionLauncher = registerForActivityResult(PermissionController.createRequestPermissionResultContract()) { granted ->
        grantedPermissions = granted
        if (exercisePermission in granted) readSessions() else finishWithError("No autorizaste el acceso a tus entrenamientos.")
    }
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        if (HealthConnectClient.getSdkStatus(this) != HealthConnectClient.SDK_AVAILABLE) {
            finishWithError("Health Connect no está disponible. Instálalo o actualízalo desde Google Play.")
            return
        }
        lifecycleScope.launch {
            try {
                client = HealthConnectClient.getOrCreate(this@HealthConnectActivity)
                grantedPermissions = client.permissionController.getGrantedPermissions()
                if (exercisePermission in grantedPermissions) readSessions() else permissionLauncher.launch(permissions)
            } catch (_: Exception) { finishWithError("No se pudo preparar la conexión de salud en este dispositivo.") }
        }
    }
    private fun readSessions() {
        lifecycleScope.launch {
            try {
                val end = Instant.now()
                val range = TimeRangeFilter.between(end.minus(Duration.ofDays(30)), end)
                val sessions = readAll(ExerciseSessionRecord::class, range)
                val distances = if (distancePermission in grantedPermissions) readAll(DistanceRecord::class, range) else emptyList()
                val calories = if (caloriesPermission in grantedPermissions) readAll(TotalCaloriesBurnedRecord::class, range) else emptyList()
                val samsungSessions = sessions.filter { it.metadata.dataOrigin.packageName == "com.sec.android.app.shealth" }
                val samsungDistances = distances.filter { it.metadata.dataOrigin.packageName == "com.sec.android.app.shealth" }
                val samsungCalories = calories.filter { it.metadata.dataOrigin.packageName == "com.sec.android.app.shealth" }
                val output = JSONArray()
                val zone = ZoneId.systemDefault()
                samsungSessions.forEach { session ->
                    val minutes = Duration.between(session.startTime, session.endTime).toMinutes().toInt().coerceAtLeast(0)
                    if (minutes == 0) return@forEach
                    val meters = samsungDistances.filter { it.startTime < session.endTime && it.endTime > session.startTime }.sumOf { it.distance.inMeters }
                    val kcal = samsungCalories.filter { it.startTime < session.endTime && it.endTime > session.startTime }.sumOf { it.energy.inKilocalories }.toInt()
                    val sport = when (session.exerciseType) {
                        ExerciseSessionRecord.EXERCISE_TYPE_BIKING, ExerciseSessionRecord.EXERCISE_TYPE_BIKING_STATIONARY -> "cycling"
                        ExerciseSessionRecord.EXERCISE_TYPE_RUNNING, ExerciseSessionRecord.EXERCISE_TYPE_RUNNING_TREADMILL -> "running"
                        ExerciseSessionRecord.EXERCISE_TYPE_WALKING, ExerciseSessionRecord.EXERCISE_TYPE_HIKING -> "walking"
                        ExerciseSessionRecord.EXERCISE_TYPE_SWIMMING_POOL, ExerciseSessionRecord.EXERCISE_TYPE_SWIMMING_OPEN_WATER -> "swimming"
                        ExerciseSessionRecord.EXERCISE_TYPE_SOCCER -> "football"
                        ExerciseSessionRecord.EXERCISE_TYPE_STRENGTH_TRAINING, ExerciseSessionRecord.EXERCISE_TYPE_WEIGHTLIFTING -> "strength"
                        else -> "other"
                    }
                    val label = session.title?.takeIf { it.isNotBlank() } ?: when (sport) {
                        "cycling" -> "Ciclismo"; "running" -> "Correr"; "walking" -> "Caminata"; "swimming" -> "Natación"
                        "football" -> "Fútbol"; "strength" -> "Entrenamiento de fuerza"; else -> "Otra actividad"
                    }
                    val local = session.startTime.atZone(zone)
                    output.put(JSONObject().put("id", session.metadata.id).put("activity_date", local.toLocalDate().toString())
                        .put("activity_time", local.toLocalTime().withNano(0).toString()).put("sport_type", sport).put("activity_name", label)
                        .put("duration_minutes", minutes).put("distance_km", if (meters > 0) meters / 1000.0 else JSONObject.NULL)
                        .put("calories_kcal", if (kcal > 0) kcal else JSONObject.NULL))
                }
                setResult(RESULT_OK, Intent().putExtra("health_connect_result", JSONObject().put("sessions", output).toString()))
                finish()
            } catch (_: Exception) { finishWithError("No se pudieron importar los entrenamientos. Comprueba los permisos de Health Connect.") }
        }
    }
    private suspend fun <T : Record> readAll(type: KClass<T>, range: TimeRangeFilter): List<T> {
        val result = mutableListOf<T>()
        var token: String? = null
        do {
            val page = client.readRecords(ReadRecordsRequest(type, timeRangeFilter = range, pageSize = 1000, pageToken = token))
            result.addAll(page.records)
            token = page.pageToken
        } while (token != null)
        return result
    }
    private fun finishWithError(message: String) {
        setResult(RESULT_CANCELED, Intent().putExtra("health_connect_result", JSONObject().put("error", message).toString()))
        finish()
    }
}
