package pl.apt.karta.proto;

import android.content.Context;
import android.content.SharedPreferences;
import android.util.Base64;
import java.nio.charset.StandardCharsets;
import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;

public final class AptNfcStore {
    private static final String PREFS = "apt_nfc_prefs";
    private static final String KEY_CODE = "code";
    private static final String KEY_ENABLED = "enabled";
    private static final String KEY_TAP_COUNT = "tap_count";
    private static final String KEY_LAST_TAP = "last_tap";
    private static final String KEY_LAST_CMD = "last_cmd";

    public interface TapListener {
        void onTap(String code, String command, int tapCount, long timestamp);
    }

    private static volatile TapListener listener;

    private AptNfcStore() {}

    public static void setTapListener(TapListener l) {
        listener = l;
    }

    private static SharedPreferences prefs(Context ctx) {
        return ctx.getApplicationContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    public static void setPayload(Context ctx, String code, boolean enabled) {
        prefs(ctx)
            .edit()
            .putString(KEY_CODE, code == null ? "" : code)
            .putBoolean(KEY_ENABLED, enabled)
            .apply();
    }

    /** Klucz karty z parowania – kod liczony w chwili odczytu, także gdy aplikacja jest w tle. */
    public static void setKey(Context ctx, String key, String prefix, int number, int window, long offset) {
        prefs(ctx).edit()
            .putString("hk", key == null ? "" : key)
            .putString("hp", prefix == null ? "APT2" : prefix)
            .putInt("hn", number)
            .putInt("hw", window <= 0 ? 60 : window)
            .putLong("ho", offset)
            .apply();
    }

    public static String getCode(Context ctx) {
        SharedPreferences sp = prefs(ctx);
        String k = sp.getString("hk", "");
        if (k != null && !k.isEmpty()) {
            try {
                long now = System.currentTimeMillis() + sp.getLong("ho", 0L);
                long win = (now / 1000L) / sp.getInt("hw", 60);
                Mac mac = Mac.getInstance("HmacSHA256");
                mac.init(new SecretKeySpec(Base64.decode(k, Base64.DEFAULT), "HmacSHA256"));
                byte[] h = mac.doFinal(String.valueOf(win).getBytes(StandardCharsets.UTF_8));
                return sp.getString("hp", "APT2") + "." + sp.getInt("hn", 0) + "." + base32(h, 5);
            } catch (Exception e) {
                // zapasowo: ostatni kod z ekranu
            }
        }
        return sp.getString(KEY_CODE, "");
    }

    private static String base32(byte[] b, int n) {
        String abc = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
        StringBuilder out = new StringBuilder();
        int bits = 0, val = 0;
        for (int i = 0; i < n; i++) {
            val = (val << 8) | (b[i] & 0xFF);
            bits += 8;
            while (bits >= 5) {
                out.append(abc.charAt((val >>> (bits - 5)) & 31));
                bits -= 5;
            }
        }
        if (bits > 0) out.append(abc.charAt((val << (5 - bits)) & 31));
        return out.toString();
    }

    public static boolean isEnabled(Context ctx) {
        return prefs(ctx).getBoolean(KEY_ENABLED, true);
    }

    public static int getTapCount(Context ctx) {
        return prefs(ctx).getInt(KEY_TAP_COUNT, 0);
    }

    public static long getLastTapAt(Context ctx) {
        return prefs(ctx).getLong(KEY_LAST_TAP, 0L);
    }

    public static String getLastCommand(Context ctx) {
        return prefs(ctx).getString(KEY_LAST_CMD, "");
    }

    public static void recordTap(Context ctx, String code, String command) {
        SharedPreferences sp = prefs(ctx);
        int nextCount = sp.getInt(KEY_TAP_COUNT, 0) + 1;
        long now = System.currentTimeMillis();
        sp.edit()
            .putInt(KEY_TAP_COUNT, nextCount)
            .putLong(KEY_LAST_TAP, now)
            .putString(KEY_LAST_CMD, command)
            .apply();
        TapListener l = listener;
        if (l != null) {
            l.onTap(code, command, nextCount, now);
        }
    }
}
