package cn.forest.selfdiscipline;

import android.content.*;
import android.security.keystore.*;
import android.util.Base64;
import org.json.*;
import javax.crypto.*;
import javax.crypto.spec.GCMParameterSpec;
import java.security.KeyStore;
import java.util.*;

/** App-private state; login token is encrypted with an Android Keystore key. */
public final class ReminderStore {
    private static final String ALIAS = "forest-reminders-v1";
    private static JSONObject state;
    private static Context context;
    public static synchronized void init(Context input) { if (context == null) context = input.getApplicationContext(); if (state != null) return;
        try {
            String saved = context.getSharedPreferences(ALIAS, Context.MODE_PRIVATE).getString("state", "");
            if (saved.isEmpty()) state = new JSONObject();
            else {String[] parts = saved.split(":"); Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
                cipher.init(Cipher.DECRYPT_MODE, key(), new GCMParameterSpec(128, Base64.decode(parts[0], Base64.NO_WRAP)));
                state = new JSONObject(new String(cipher.doFinal(Base64.decode(parts[1], Base64.NO_WRAP)), java.nio.charset.StandardCharsets.UTF_8));}
        } catch (Exception e) {state = new JSONObject(); put("lastError", "本机提醒登录信息需要重新同步");}
        if (!state.has("deviceId")) {put("deviceId", UUID.randomUUID().toString()); persist();}
    }
    private static javax.crypto.SecretKey key() throws Exception {
        KeyStore store = KeyStore.getInstance("AndroidKeyStore"); store.load(null);
        if (!store.containsAlias(ALIAS)) {KeyGenerator generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
            generator.init(new KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).setKeySize(256).build()); generator.generateKey();}
        return (javax.crypto.SecretKey) store.getKey(ALIAS, null);
    }
    private static void put(String key, Object value) {try {state.put(key, value);} catch (JSONException e) {throw new IllegalStateException(e);} }
    private static void persist() {
        try {Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding"); cipher.init(Cipher.ENCRYPT_MODE, key());
            String blob = Base64.encodeToString(cipher.getIV(), Base64.NO_WRAP) + ":" + Base64.encodeToString(cipher.doFinal(state.toString().getBytes(java.nio.charset.StandardCharsets.UTF_8)), Base64.NO_WRAP);
            if (!context.getSharedPreferences(ALIAS, Context.MODE_PRIVATE).edit().putString("state", blob).commit()) throw new IllegalStateException("State write failed");
        } catch (Exception e) {throw new IllegalStateException("提醒设置未能保存", e);}
    }
    public static synchronized JSONObject snapshot() {try {return new JSONObject(state.toString());}catch(JSONException e){throw new IllegalStateException(e);} }
    public static synchronized String text(String key) {return state.optString(key, "");}
    public static synchronized long number(String key) {return state.optLong(key, 0);}
    public static synchronized boolean enabled() {return state.optBoolean("enabled", false) && number("expiresAt") > System.currentTimeMillis() && !text("token").isEmpty();}
    public static synchronized boolean sessionMatches(JSONObject previous) {return text("accountId").equals(previous.optString("accountId")) && text("token").equals(previous.optString("token"));}
    public static synchronized void session(String accountId, String token, long expiresAt, String nickname) {
        boolean same = accountId.equals(text("accountId")); String device = text("deviceId");
        if (!same) {state = new JSONObject(); put("deviceId", device); put("epoch", UUID.randomUUID().toString());}
        else if (!token.equals(text("token"))) {state.remove("config"); state.remove("nextAlarm"); put("epoch", UUID.randomUUID().toString());}
        put("accountId", accountId); put("token", token); put("expiresAt", expiresAt); put("nickname", nickname); persist();
    }
    public static synchronized void clear() {String device = text("deviceId"); state = new JSONObject(); put("deviceId", device); put("epoch", UUID.randomUUID().toString()); persist();}
    public static synchronized void enable(boolean enabled) {put("enabled", enabled); if (!state.has("epoch")) put("epoch", UUID.randomUUID().toString()); persist();}
    public static synchronized void status(String error) {put("lastError", error); persist();}
    public static synchronized boolean config(JSONObject previous, JSONObject config) {
        if (!sessionMatches(previous) || !text("accountId").equals(config.optString("accountId"))) return false;
        JSONArray values = config.optJSONArray("definitions"); if (values == null || values.length() > 1000) throw new IllegalArgumentException("提醒配置无效");
        parse(values); // Validate all definitions before replacing any prior configuration.
        put("config", config); put("lastSync", System.currentTimeMillis()); put("lastError", ""); persist(); return true;
    }
    private static List<ReminderPlanner.Definition> parse(JSONArray rows) {
        List<ReminderPlanner.Definition> result = new ArrayList<>();
        for (int i = 0; i < rows.length(); i++) {JSONObject row = rows.optJSONObject(i); if (row == null) throw new IllegalArgumentException("排期格式不正确");
            ReminderPlanner.Definition d = new ReminderPlanner.Definition(); d.id = row.optString("id"); d.title = row.optString("title"); d.goalId = row.optString("goalId");
            d.startDate = row.optString("startDate"); d.endDate = row.optString("endDate"); d.startTime = row.optString("startTime"); d.repeatMode = row.optString("repeatMode");
            JSONArray days = row.optJSONArray("weekdays"), excluded = row.optJSONArray("excludedDates");
            if (days == null || days.length() > 7 || excluded == null || excluded.length() > 100) throw new IllegalArgumentException("排期日期不正确");
            for (int j = 0; j < days.length(); j++) d.weekdays.add(days.optInt(j));
            for (int j = 0; j < excluded.length(); j++) d.excludedDates.add(excluded.optString(j));
            if (!d.valid()) throw new IllegalArgumentException("排期内容不正确"); result.add(d);
        }
        return result;
    }
    public static synchronized JSONObject config() {JSONObject value = state.optJSONObject("config"); return value == null ? new JSONObject() : value;}
    public static synchronized List<ReminderPlanner.Definition> definitions() {JSONArray rows = config().optJSONArray("definitions"); return rows == null ? new ArrayList<>() : parse(rows);}
    public static synchronized Set<String> seen() {JSONObject seen = state.optJSONObject("seen"); Set<String> result = new HashSet<>(); if (seen != null) seen.keys().forEachRemaining(result::add); return result;}
    public static synchronized boolean markSeen(String id, long at) {
        JSONObject seen = state.optJSONObject("seen"); if (seen == null) seen = new JSONObject(); if (seen.has(id)) return false;
        List<String> keys = new ArrayList<>(); seen.keys().forEachRemaining(keys::add);
        for (String key : keys) if (seen.optLong(key) < System.currentTimeMillis() - 3 * 86400000L) seen.remove(key);
        while (seen.length() >= 256) {String oldest = null; for (Iterator<String> it = seen.keys(); it.hasNext();) {String key = it.next(); if (oldest == null || seen.optLong(key) < seen.optLong(oldest)) oldest = key;} if (oldest != null) seen.remove(oldest); else break;}
        try {seen.put(id, at);}catch(JSONException e){throw new IllegalStateException(e);} put("seen", seen); persist(); return true;
    }
    public static synchronized String tap(String goalId, String date) {
        String nonce = UUID.randomUUID().toString(); JSONObject taps = state.optJSONObject("taps"); if (taps == null || taps.length() > 256) taps = new JSONObject();
        try {taps.put(nonce, new JSONObject().put("accountId", text("accountId")).put("goalId", goalId).put("date", date).put("at", System.currentTimeMillis()));}
        catch(JSONException e){throw new IllegalStateException(e);} put("taps", taps); persist(); return nonce;
    }
    public static synchronized void acceptTap(String nonce) {JSONObject taps = state.optJSONObject("taps"); JSONObject tap = taps == null ? null : taps.optJSONObject(nonce);
        if (tap != null && text("accountId").equals(tap.optString("accountId")) && System.currentTimeMillis() - tap.optLong("at") < 86400000L) {put("pendingTap", tap); taps.remove(nonce); persist();}}
    public static synchronized JSONObject consumeTap() {JSONObject tap = state.optJSONObject("pendingTap"); if (tap == null) return new JSONObject(); state.remove("pendingTap"); persist(); return text("accountId").equals(tap.optString("accountId")) ? tap : new JSONObject();}
    public static synchronized void nextAlarm(long at) {put("nextAlarm", at); persist();}
    private ReminderStore() {}
}
