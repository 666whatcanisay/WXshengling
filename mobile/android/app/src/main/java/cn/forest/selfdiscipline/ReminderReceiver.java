package cn.forest.selfdiscipline;

import android.content.*;

public class ReminderReceiver extends BroadcastReceiver {
    @Override public void onReceive(Context context, Intent intent) {ReminderStore.init(context);
        if ("forest.reminder.ALARM".equals(intent.getAction())) {
            if (!ReminderStore.text("epoch").equals(intent.getStringExtra("epoch")) || !ReminderStore.enabled()) return;
            for (ReminderPlanner.Event event : ReminderPlanner.due(ReminderStore.definitions(), System.currentTimeMillis(), true)) ReminderNotifications.show(context, event);
        }
        ReminderAlarms.schedule(context);
        if (!"forest.reminder.ALARM".equals(intent.getAction()) && ReminderStore.enabled()) ReminderRuntime.start(context);
    }
}
