package cn.forest.selfdiscipline;

import android.content.Intent;
import com.getcapacitor.*;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "ForestReminders")
public final class ForestRemindersPlugin extends Plugin {
    @Override public void load() {ReminderStore.init(getContext());}
    @PluginMethod public void setSession(PluginCall call) {
        String account = call.getString("accountId", ""), token = call.getString("token", ""); Long expires = call.getLong("expiresAt", 0L);
        if (!account.matches("[\\w.-]{1,128}") || !token.matches("[a-f0-9]{64}") || expires <= System.currentTimeMillis()) {call.reject("登录信息无效"); return;}
        try {ReminderRuntime.session(getContext(), account, token, expires, call.getString("nickname", "")); call.resolve();} catch (RuntimeException e) {call.reject("本机提醒登录同步失败");}
    }
    @PluginMethod public void clearSession(PluginCall call) {ReminderRuntime.clear(getContext()); call.resolve();}
    @PluginMethod public void refresh(PluginCall call) {ReminderRuntime.refresh(getContext()); call.resolve();}
    @PluginMethod public void openSettings(PluginCall call) {getActivity().startActivity(new Intent(getContext(), ReminderSettingsActivity.class)); call.resolve();}
    @PluginMethod public void consumeTap(PluginCall call) {try {call.resolve(JSObject.fromJSONObject(ReminderStore.consumeTap()));} catch (org.json.JSONException e) {call.reject("提醒跳转内容无效");}}
}
