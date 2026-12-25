package cn.forest.selfdiscipline;

import com.getcapacitor.BridgeActivity;
import android.os.Bundle;
import android.content.Intent;

public class MainActivity extends BridgeActivity {
    @Override public void onCreate(Bundle saved) {registerPlugin(ForestRemindersPlugin.class); ReminderNotifications.acceptIntent(this, getIntent()); super.onCreate(saved);}
    @Override protected void onNewIntent(Intent intent) {ReminderNotifications.acceptIntent(this, intent); super.onNewIntent(intent);}
}
