package cn.forest.selfdiscipline;

import android.Manifest;
import android.app.*;
import android.content.*;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.net.Uri;
import android.os.*;
import android.provider.Settings;
import android.view.*;
import android.widget.*;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import java.text.SimpleDateFormat;
import java.util.*;

public final class ReminderSettingsActivity extends Activity {
    private TextView status; private final Handler handler = new Handler(Looper.getMainLooper());
    private final Runnable ticker = new Runnable() {public void run() {render(); handler.postDelayed(this, 2000);}};
    @Override public void onCreate(Bundle saved) {super.onCreate(saved); ReminderStore.init(this); ReminderNotifications.channels(this);
        WindowCompat.enableEdgeToEdge(getWindow());
        WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView()).setAppearanceLightStatusBars(false);
        WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView()).setAppearanceLightNavigationBars(false);
        ScrollView scroll = new ScrollView(this); scroll.setBackgroundColor(Color.rgb(45, 74, 62));
        ViewCompat.setOnApplyWindowInsetsListener(scroll, (view, insets) -> {
            androidx.core.graphics.Insets safe = insets.getInsets(WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout());
            view.setPadding(safe.left, safe.top, safe.right, safe.bottom); return insets;
        });
        LinearLayout layout = new LinearLayout(this); layout.setOrientation(LinearLayout.VERTICAL); int pad = (int)(22 * getResources().getDisplayMetrics().density); layout.setPadding(pad, pad, pad, pad); scroll.addView(layout);
        TextView title = text("任务到点提醒", 25); layout.addView(title); status = text("", 15); status.setPadding(0, pad, 0, pad); layout.addView(status);
        button(layout, "开启提醒 / 重新连接", () -> {if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, 24); else {ReminderRuntime.enable(this); render();}});
        button(layout, "发送一条测试通知", () -> {
            ReminderPlanner.Definition d = new ReminderPlanner.Definition(); d.id = "task:test-" + System.currentTimeMillis(); d.title = "AI自律森林 · 测试提醒"; d.goalId = ""; d.startDate = java.time.LocalDate.now(ReminderPlanner.ZONE).toString(); d.startTime = java.time.LocalTime.now(ReminderPlanner.ZONE).withSecond(0).withNano(0).toString();
            String result = ReminderNotifications.show(this, new ReminderPlanner.Event(d, java.time.LocalDate.now(ReminderPlanner.ZONE)));
            Toast.makeText(this, "posted".equals(result) ? "已发送，请查看顶部通知" : "请先开启提醒并允许通知", Toast.LENGTH_LONG).show();
        });
        button(layout, "通知声音与顶部横幅", () -> {
            if (Build.VERSION.SDK_INT >= 26) open(new Intent(Settings.ACTION_CHANNEL_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, getPackageName()).putExtra(Settings.EXTRA_CHANNEL_ID, ReminderNotifications.ALERTS));
            else open(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + getPackageName())));
        });
        button(layout, "允许准时闹钟", () -> {if (Build.VERSION.SDK_INT >= 31) open(new Intent(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM, Uri.parse("package:" + getPackageName()))); else Toast.makeText(this, "此系统无需单独授权", Toast.LENGTH_SHORT).show();});
        button(layout, "后台与电池设置", () -> open(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + getPackageName()))));
        button(layout, "关闭提醒", () -> {ReminderRuntime.disable(this); render();});
        layout.addView(text("提醒采用北京时间，按账号中已保存的开始时刻、星期和截止日执行。开启后通知栏会保留一条安静的服务通知。\n\n请在手机设置允许后台运行；部分品牌还需打开自启动。系统静音、勿扰、强行停止或关闭横幅会影响声音和提示。断网时使用最近同步的计划，本地兜底可能稍晚约 10 秒；未允许准时闹钟时可能进一步延迟。", 14));
        button(layout, "返回 App", this::finish); setContentView(scroll);
    }
    private TextView text(String value, int size) {TextView view = new TextView(this); view.setText(value); view.setTextSize(size); view.setTextColor(Color.rgb(246, 239, 206)); view.setLineSpacing(7, 1); return view;}
    private void button(LinearLayout layout, String label, Runnable action) {Button button = new Button(this); button.setText(label); button.setAllCaps(false); layout.addView(button, new LinearLayout.LayoutParams(-1, -2)); button.setOnClickListener(v -> action.run());}
    private void open(Intent intent) {try {startActivity(intent);}catch (RuntimeException e) {Toast.makeText(this, "请在系统设置中打开本 App 的相关权限", Toast.LENGTH_LONG).show();}}
    private String time(long at) {if (at <= 0) return "暂无"; SimpleDateFormat format = new SimpleDateFormat("MM-dd HH:mm:ss", Locale.CHINA); format.setTimeZone(TimeZone.getTimeZone("Asia/Shanghai")); return format.format(new Date(at));}
    private void render() {status.setText("当前账号：" + (ReminderStore.text("nickname").isEmpty() ? "尚未登录" : ReminderStore.text("nickname")) + "\n提醒：" + (ReminderStore.enabled() ? "已开启" : "未开启") + "\n通知权限：" + (ReminderNotifications.allowed(this) ? "已允许" : "未允许") + "\n准时闹钟：" + (ReminderAlarms.exact(this) ? "已允许" : "未允许，可能延迟") + "\n已同步计划：" + ReminderStore.definitions().size() + " 条\n最近同步：" + time(ReminderStore.number("lastSync")) + "\n下次本地兜底：" + time(ReminderStore.number("nextAlarm")) + (ReminderStore.text("lastError").isEmpty() ? "" : "\n" + ReminderStore.text("lastError")));}
    @Override public void onResume() {super.onResume(); ReminderAlarms.schedule(this); handler.post(ticker);}
    @Override public void onPause() {handler.removeCallbacks(ticker); super.onPause();}
    @Override public void onRequestPermissionsResult(int request, String[] permissions, int[] grants) {super.onRequestPermissionsResult(request, permissions, grants); if (request == 24 && grants.length > 0 && grants[0] == PackageManager.PERMISSION_GRANTED) ReminderRuntime.enable(this); render();}
}
