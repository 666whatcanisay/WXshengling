package cn.forest.selfdiscipline;

import android.Manifest;
import android.app.*;
import android.content.*;
import android.content.pm.PackageManager;
import android.media.AudioAttributes;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.content.ContextCompat;
import org.json.JSONObject;

public final class ReminderNotifications {
    public static final String ALERTS = "forest_task_reminders_v1", SERVICE = "forest_reminder_service_v1";
    public static final int SERVICE_ID = 2401;
    public static void channels(Context context) {if (Build.VERSION.SDK_INT < 26) return; NotificationManager manager = context.getSystemService(NotificationManager.class);
        if (manager.getNotificationChannel(ALERTS) == null) {NotificationChannel channel = new NotificationChannel(ALERTS, "任务到点提醒", NotificationManager.IMPORTANCE_HIGH);
            channel.setDescription("按账号计划显示到点通知和系统提示音"); channel.enableVibration(true);
            channel.setSound(Settings.System.DEFAULT_NOTIFICATION_URI, new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_NOTIFICATION).build()); manager.createNotificationChannel(channel);}
        if (manager.getNotificationChannel(SERVICE) == null) {NotificationChannel channel = new NotificationChannel(SERVICE, "后台提醒连接", NotificationManager.IMPORTANCE_LOW);
            channel.setSound(null, null); channel.enableVibration(false); manager.createNotificationChannel(channel);}
    }
    public static boolean allowed(Context context) {channels(context);
        if (Build.VERSION.SDK_INT >= 33 && ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) return false;
        if (!NotificationManagerCompat.from(context).areNotificationsEnabled()) return false;
        return Build.VERSION.SDK_INT < 26 || context.getSystemService(NotificationManager.class).getNotificationChannel(ALERTS).getImportance() != NotificationManager.IMPORTANCE_NONE;
    }
    public static Notification service(Context context) {channels(context); Intent intent = new Intent(context, ReminderSettingsActivity.class);
        PendingIntent pending = PendingIntent.getActivity(context, SERVICE_ID, intent, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        return new NotificationCompat.Builder(context, SERVICE).setSmallIcon(R.drawable.ic_stat_reminder).setContentTitle("任务提醒服务运行中")
            .setContentText("保持服务器连接；到点提醒另有提示音").setContentIntent(pending).setOngoing(true).setSilent(true).setPriority(NotificationCompat.PRIORITY_LOW).build();
    }
    public static synchronized String show(Context context, ReminderPlanner.Event event) {
        synchronized (ReminderStore.class) {
        if (!ReminderStore.enabled()) return "disabled";
        if (!allowed(context)) return "permission_denied";
        if (ReminderStore.seen().contains(event.id)) return "duplicate";
        String nonce = ReminderStore.tap(event.goalId, event.date);
        Intent intent = new Intent(context, MainActivity.class).setAction("forest.reminder.OPEN").setData(Uri.parse("forest-reminder://tap/" + nonce))
            .addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent pending = PendingIntent.getActivity(context, event.id.hashCode(), intent, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        NotificationCompat.Builder builder = new NotificationCompat.Builder(context, ALERTS).setSmallIcon(R.drawable.ic_stat_reminder).setContentTitle(event.title)
            .setContentText(event.body).setStyle(new NotificationCompat.BigTextStyle().bigText(event.body)).setAutoCancel(true).setContentIntent(pending)
            .setCategory(NotificationCompat.CATEGORY_REMINDER).setPriority(NotificationCompat.PRIORITY_HIGH).setVisibility(NotificationCompat.VISIBILITY_PRIVATE)
            .setDefaults(NotificationCompat.DEFAULT_SOUND | NotificationCompat.DEFAULT_VIBRATE).setWhen(event.at).setShowWhen(true);
        try {NotificationManagerCompat.from(context).notify(ReminderStore.text("accountId") + ":" + event.id, 2402, builder.build());
            ReminderStore.markSeen(event.id, event.at); return "posted";
        } catch (SecurityException e) {return "permission_denied";}
        }
    }
    public static String remote(Context context, JSONObject message) {
        JSONObject config = ReminderStore.config();
        if (!ReminderStore.enabled() || !ReminderStore.text("accountId").equals(message.optString("accountId")) ||
            !config.optString("bindingId").equals(message.optString("bindingId")) || config.optLong("bindingVersion") != message.optLong("bindingVersion")) return "ignored";
        for (ReminderPlanner.Event event : ReminderPlanner.due(ReminderStore.definitions(), System.currentTimeMillis(), false))
            if (event.id.equals(message.optString("id")) && event.at == message.optLong("at")) return show(context, event);
        return "expired";
    }
    public static void acceptIntent(Context context, Intent intent) {ReminderStore.init(context); Uri data = intent == null ? null : intent.getData();
        if (data != null && "forest-reminder".equals(data.getScheme()) && "tap".equals(data.getHost()) && data.getLastPathSegment() != null) ReminderStore.acceptTap(data.getLastPathSegment());}
    private ReminderNotifications() {}
}
