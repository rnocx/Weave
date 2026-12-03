package me.interdo.weave

import android.Manifest
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat

class NativeNotifications(private val context: Context) {
    init {
        context.getSystemService(NotificationManager::class.java).createNotificationChannel(
            NotificationChannel(CHANNEL, context.getString(R.string.notification_channel), NotificationManager.IMPORTANCE_DEFAULT)
        )
    }

    fun permission(): String {
        if (Build.VERSION.SDK_INT >= 33 && ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            return if (context.getSharedPreferences("notifications", Context.MODE_PRIVATE).getBoolean("asked", false)) "denied" else "default"
        }
        val manager = context.getSystemService(NotificationManager::class.java)
        return if (NotificationManagerCompat.from(context).areNotificationsEnabled() &&
            manager.getNotificationChannel(CHANNEL)?.importance != NotificationManager.IMPORTANCE_NONE) "granted" else "denied"
    }

    fun markPermissionRequested() {
        context.getSharedPreferences("notifications", Context.MODE_PRIVATE).edit().putBoolean("asked", true).apply()
    }

    fun show(tag: String, title: String, body: String) {
        require(tag.startsWith("weave-") && tag.length in 7..256)
        if (permission() != "granted") return
        val intent = Intent(context, MainActivity::class.java)
            .setAction("${context.packageName}.OPEN_BUFFER.$tag")
            .putExtra(EXTRA_BUFFER, tag.removePrefix("weave-"))
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP)
        val pending = PendingIntent.getActivity(context, 0, intent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
        val notification = NotificationCompat.Builder(context, CHANNEL)
            .setSmallIcon(R.drawable.ic_weave)
            .setContentTitle(title.take(160))
            .setContentText(body.take(1000))
            .setStyle(NotificationCompat.BigTextStyle().bigText(body.take(1000)))
            .setVisibility(NotificationCompat.VISIBILITY_PRIVATE)
            .setContentIntent(pending)
            .setOnlyAlertOnce(true)
            .setAutoCancel(true)
            .build()
        context.getSystemService(NotificationManager::class.java).notify(tag, 0, notification)
    }

    fun close(tag: String) { context.getSystemService(NotificationManager::class.java).cancel(tag, 0) }

    companion object {
        const val CHANNEL = "weave-messages"
        const val EXTRA_BUFFER = "weave.buffer"
    }
}
