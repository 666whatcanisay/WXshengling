package cn.forest.selfdiscipline;

import android.content.*;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.content.ContextCompat;
import okhttp3.*;
import org.json.*;
import java.util.concurrent.*;

/** The only native API origin is the existing HTTPS gateway. Never accept URLs from WebView data. */
public final class ReminderRuntime {
    public static final OkHttpClient HTTP = new OkHttpClient.Builder().connectTimeout(15, TimeUnit.SECONDS).readTimeout(20, TimeUnit.SECONDS).callTimeout(30, TimeUnit.SECONDS).pingInterval(25, TimeUnit.SECONDS).build();
    public static final ExecutorService IO = Executors.newSingleThreadExecutor();
    public static final class ApiException extends Exception {final int status; ApiException(int status, String message) {super(message); this.status = status;}}
    public static JSONObject api(String action, JSONObject snapshot) throws Exception {
        JSONObject data = new JSONObject().put("device_id", snapshot.optString("deviceId"));
        Request request = new Request.Builder().url("https://47.112.222.105/api")
            .header("Authorization", "Bearer " + snapshot.optString("token"))
            .post(RequestBody.create(new JSONObject().put("action", action).put("data", data).toString(), MediaType.get("application/json"))).build();
        try (Response response = HTTP.newCall(request).execute()) {
            if (!response.isSuccessful()) throw new ApiException(response.code(), response.code() == 401 ? "登录已过期，请重新登录" : "服务器暂时未能同步提醒");
            JSONObject value = new JSONObject(response.body().string());
            if (value.optInt("code", -1) != 0 || value.optJSONObject("data") == null) throw new ApiException(502, "服务器返回的提醒配置不正确");
            return value.getJSONObject("data");
        }
    }
    public static void start(Context context) {
        ReminderStore.init(context);
        if (!ReminderStore.enabled() || !ReminderNotifications.allowed(context)) return;
        try {ContextCompat.startForegroundService(context, new Intent(context, ReminderService.class));}
        catch (RuntimeException e) {ReminderStore.status("请打开 App 的任务提醒设置，恢复后台连接");}
    }
    public static void stop(Context context) {context.stopService(new Intent(context, ReminderService.class)); ReminderAlarms.cancel(context); NotificationManagerCompat.from(context).cancelAll();}
    public static void session(Context context, String account, String token, long expires, String nickname) {
        ReminderStore.init(context);
        synchronized (ReminderStore.class) {
            boolean changed = !account.equals(ReminderStore.text("accountId")) || !token.equals(ReminderStore.text("token"));
            if (changed) stop(context);
            ReminderStore.session(account, token, expires, nickname);
        }
        if (ReminderStore.enabled()) start(context);
    }
    public static void clear(Context context) {
        ReminderStore.init(context); JSONObject old;
        synchronized (ReminderStore.class) {old = ReminderStore.snapshot(); ReminderStore.clear(); stop(context);}
        if (!old.optString("token").isEmpty()) IO.execute(() -> {try {api("mobileReminderDisable", old);} catch (Exception ignored) {}});
    }
    public static void disable(Context context) {
        JSONObject old;
        synchronized (ReminderStore.class) {old = ReminderStore.snapshot(); ReminderStore.enable(false); stop(context);}
        IO.execute(() -> {try {api("mobileReminderDisable", old);} catch (Exception e) {if (ReminderStore.sessionMatches(old) && !ReminderStore.enabled()) ReminderStore.status("本机已关闭；云端设备解绑将在下次联网时重试");}});
    }
    public static void enable(Context context) {
        if (ReminderStore.number("expiresAt") <= System.currentTimeMillis()) {ReminderStore.status("请先登录 App 账号"); return;}
        if (!ReminderNotifications.allowed(context)) {ReminderStore.status("请先允许任务通知"); return;}
        ReminderStore.enable(true); start(context);
    }
    public static JSONObject fetch(Context context, boolean register) throws Exception {
        JSONObject before = ReminderStore.snapshot();
        if (!ReminderStore.enabled()) throw new IllegalStateException("提醒未开启");
        try {
            JSONObject value = api(register ? "mobileReminderRegister" : "mobileReminderConfig", before);
            synchronized (ReminderStore.class) {
                if (!ReminderStore.enabled() || !ReminderStore.config(before, value)) throw new IllegalStateException("账号或提醒状态已变化");
                ReminderAlarms.schedule(context);
            }
            return value;
        } catch (ApiException e) {
            synchronized (ReminderStore.class) {
                if (ReminderStore.sessionMatches(before)) {
                    // A revoked binding cannot silently re-enable itself during a refresh.
                    if (e.status == 401 || e.status == 403) {ReminderStore.enable(false); stop(context);}
                    ReminderStore.status(e.getMessage());
                }
            }
            throw e;
        }
    }
    public static void refresh(Context context) {if (ReminderStore.enabled()) start(context);}
    private ReminderRuntime() {}
}
