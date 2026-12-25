package cn.forest.selfdiscipline;

import android.app.*;
import android.content.*;
import android.content.pm.ServiceInfo;
import android.os.*;
import androidx.core.app.ServiceCompat;
import okhttp3.*;
import org.json.*;

public final class ReminderService extends Service {
    private final Handler handler = new Handler(Looper.getMainLooper());
    private WebSocket socket;
    private boolean stopped, fetching, registered;
    private int generation, failures;
    private final Runnable refresh = () -> connect(false);
    @Override public void onCreate() {super.onCreate(); ReminderStore.init(this); ReminderNotifications.channels(this);
        ServiceCompat.startForeground(this, ReminderNotifications.SERVICE_ID, ReminderNotifications.service(this), Build.VERSION.SDK_INT >= 34 ? ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE : 0);
    }
    @Override public int onStartCommand(Intent intent, int flags, int startId) {
        if (!ReminderStore.enabled() || !ReminderNotifications.allowed(this)) {stopSelf(); return START_NOT_STICKY;}
        // Multiple refresh requests coalesce while one configuration request is running.
        handler.removeCallbacks(refresh); connect(!registered); return START_STICKY;
    }
    private void connect(boolean register) {
        if (stopped || fetching) return;
        if (!ReminderStore.enabled() || !ReminderNotifications.allowed(this)) {stopSelf(); return;}
        fetching = true; final int attempt = ++generation;
        final JSONObject previous = ReminderStore.snapshot();
        ReminderRuntime.IO.execute(() -> {
            try {
                JSONObject config = ReminderRuntime.fetch(this, register);
                handler.post(() -> {
                    fetching = false;
                    if (stopped || attempt != generation || !ReminderStore.sessionMatches(previous) || !ReminderStore.enabled()) return;
                    registered = true;
                    if (socket != null) socket.cancel();
                    // Only this fixed WSS endpoint is allowed, regardless of server JSON.
                    Request request = new Request.Builder().url("wss://47.112.222.105/reminders/connect")
                        .header("Authorization", "Bearer " + config.optString("ticket"))
                        .header("X-Forest-Device", config.optString("bindingId")).build();
                    socket = ReminderRuntime.HTTP.newWebSocket(request, listener(attempt, previous, config));
                });
            } catch (Exception e) {handler.post(() -> {fetching = false; if (stopped || attempt != generation || !ReminderStore.sessionMatches(previous)) return;
                ReminderStore.status(e instanceof ReminderRuntime.ApiException ? e.getMessage() : "连接中断，正在重连；已同步的本地提醒仍保留"); retry();});}
        });
    }
    private WebSocketListener listener(int attempt, JSONObject previous, JSONObject expected) {return new WebSocketListener() {
        private boolean current() {return !stopped && attempt == generation && ReminderStore.sessionMatches(previous) && ReminderStore.enabled();}
        @Override public void onOpen(WebSocket ws, Response response) {handler.post(() -> {if (!current()) {ws.cancel(); return;} failures = 0; ReminderStore.status("");
            handler.removeCallbacks(refresh); handler.postDelayed(refresh, Math.max(1000, Math.min(12 * 60000L, expected.optLong("ticketExpiresAt") - System.currentTimeMillis() - 60000)));});}
        @Override public void onMessage(WebSocket ws, String text) {handler.post(() -> {
            if (!current()) return;
            try {JSONObject value = new JSONObject(text);
                if ("config".equals(value.optString("type"))) {
                    if (!expected.optString("accountId").equals(value.optString("accountId")) || !expected.optString("bindingId").equals(value.optString("bindingId")) || expected.optLong("bindingVersion") != value.optLong("bindingVersion")) {ws.close(1008, "Account changed"); return;}
                    // Config packets do not carry the secret; retain our current connection ticket.
                    value.put("ticket", expected.optString("ticket"));
                    if (ReminderStore.config(previous, value)) ReminderAlarms.schedule(ReminderService.this);
                } else if ("reminder".equals(value.optString("type"))) {
                    String outcome = ReminderNotifications.remote(ReminderService.this, value);
                    ws.send(new JSONObject().put("type", "ack").put("id", value.optString("id")).put("outcome", outcome).toString());
                    ReminderAlarms.schedule(ReminderService.this);
                }
            } catch (Exception e) {ws.close(1008, "Invalid configuration");}
        });}
        @Override public void onClosing(WebSocket ws, int code, String reason) {ws.close(code, reason);}
        @Override public void onClosed(WebSocket ws, int code, String reason) {handler.post(() -> {if (current()) retry();});}
        @Override public void onFailure(WebSocket ws, Throwable error, Response response) {handler.post(() -> {if (current()) {ReminderStore.status("服务器连接中断，正在重连；本地提醒兜底"); retry();}});}
    };}
    private void retry() {if (!ReminderStore.enabled()) {stopSelf(); return;} handler.removeCallbacks(refresh); handler.postDelayed(refresh, Math.min(60000, 2000L << Math.min(failures++, 5)));}
    @Override public void onDestroy() {stopped = true; generation++; handler.removeCallbacksAndMessages(null); if (socket != null) socket.cancel(); ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE); super.onDestroy();}
    @Override public IBinder onBind(Intent intent) {return null;}
}
