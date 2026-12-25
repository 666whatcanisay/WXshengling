package cn.forest.selfdiscipline;

import android.app.*;
import android.content.*;
import android.os.Build;

public final class ReminderAlarms {
    public static boolean exact(Context context) {return Build.VERSION.SDK_INT < 31 || context.getSystemService(AlarmManager.class).canScheduleExactAlarms();}
    private static PendingIntent pending(Context context) {Intent intent = new Intent(context, ReminderReceiver.class).setAction("forest.reminder.ALARM").putExtra("epoch", ReminderStore.text("epoch"));
        return PendingIntent.getBroadcast(context, 2403, intent, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);}
    public static void cancel(Context context) {context.getSystemService(AlarmManager.class).cancel(pending(context)); ReminderStore.nextAlarm(0);}
    public static void schedule(Context context) {ReminderStore.init(context);
        if (!ReminderStore.enabled() || !ReminderNotifications.allowed(context)) {cancel(context); return;}
        long next = ReminderPlanner.nextAlarm(ReminderStore.definitions(), System.currentTimeMillis(), ReminderStore.seen());
        if (next == 0 || next >= ReminderStore.number("expiresAt")) {cancel(context); return;}
        AlarmManager manager = context.getSystemService(AlarmManager.class);
        try {if (exact(context)) manager.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, next, pending(context)); else manager.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, next, pending(context));
            ReminderStore.nextAlarm(next);
        } catch (SecurityException e) {manager.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, next, pending(context)); ReminderStore.nextAlarm(next);}
    }
    private ReminderAlarms() {}
}
