package pl.apt.karta.proto;

import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.nfc.NdefMessage;
import android.nfc.NdefRecord;
import android.nfc.NfcAdapter;
import android.nfc.Tag;
import android.nfc.tech.IsoDep;
import android.nfc.tech.Ndef;
import android.os.Build;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.os.VibratorManager;
import android.provider.Settings;
import android.view.WindowManager;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;

@CapacitorPlugin(name = "AptNfc")
public class AptNfcPlugin extends Plugin {

    private static final byte[] SELECT_APT_AID = new byte[] {
        0x00, (byte) 0xA4, 0x04, 0x00, 0x09,
        (byte) 0xF0, 0x41, 0x50, 0x54, 0x32, 0x43, 0x41, 0x52, 0x44,
        0x00
    };
    private static final byte[] GET_DATA_APT = new byte[] {
        (byte) 0x80, (byte) 0xCA, 0x00, 0x00, 0x00
    };

    private volatile boolean readerActive = false;
    private ConnectivityManager connectivityManager;
    private ConnectivityManager.NetworkCallback networkCallback;
    private android.content.BroadcastReceiver nfcReceiver;

    @Override
    public void load() {
        super.load();
        connectivityManager = (ConnectivityManager) getContext().getSystemService(Context.CONNECTIVITY_SERVICE);
        if (connectivityManager != null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
            networkCallback = new ConnectivityManager.NetworkCallback() {
                @Override
                public void onAvailable(Network network) {
                    emitNetwork();
                }

                @Override
                public void onLost(Network network) {
                    // utrata domyślnej sieci: od razu offline (getActiveNetwork bywa jeszcze starą siecią)
                    emitNetwork(false);
                }

                @Override
                public void onCapabilitiesChanged(Network network, NetworkCapabilities caps) {
                    emitNetwork(caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET));
                }
            };
            try {
                connectivityManager.registerDefaultNetworkCallback(networkCallback);
            } catch (Exception ignored) {}
        }
        nfcReceiver = new android.content.BroadcastReceiver() {
            @Override
            public void onReceive(Context c, Intent i) {
                notifyListeners("nfcState", buildStatusObject());
            }
        };
        try {
            android.content.IntentFilter f = new android.content.IntentFilter(NfcAdapter.ACTION_ADAPTER_STATE_CHANGED);
            if (Build.VERSION.SDK_INT >= 33) {
                getContext().registerReceiver(nfcReceiver, f, Context.RECEIVER_EXPORTED);
            } else {
                getContext().registerReceiver(nfcReceiver, f);
            }
        } catch (Exception ignored) {}
        AptNfcStore.setTapListener((code, command, tapCount, timestamp) -> {
            vibrateSuccess();
            JSObject data = new JSObject();
            data.put("code", code);
            data.put("command", command);
            data.put("tapCount", tapCount);
            data.put("timestamp", timestamp);
            notifyListeners("nfcTap", data);
        });
    }

    @Override
    protected void handleOnResume() {
        super.handleOnResume();
        emitNetwork();
        notifyListeners("nfcState", buildStatusObject());
    }

    @Override
    protected void handleOnDestroy() {
        if (connectivityManager != null && networkCallback != null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
            try {
                connectivityManager.unregisterNetworkCallback(networkCallback);
            } catch (Exception ignored) {}
        }
        if (nfcReceiver != null) {
            try {
                getContext().unregisterReceiver(nfcReceiver);
            } catch (Exception ignored) {}
        }
        AptNfcStore.setTapListener(null);
        disableReaderInternal();
        super.handleOnDestroy();
    }

    @PluginMethod
    public void getStatus(PluginCall call) {
        call.resolve(buildStatusObject());
    }

    @PluginMethod
    public void setPayload(PluginCall call) {
        String code = call.getString("code", "");
        Boolean enabled = call.getBoolean("enabled", true);
        AptNfcStore.setPayload(getContext(), code, enabled != null && enabled);
        String key = call.getString("key", null);
        if (key != null) {
            Double off = call.getDouble("offset", 0.0);
            AptNfcStore.setKey(getContext(), key, call.getString("prefix", "APT2"), call.getInt("number", 0),
                call.getInt("window", 60), off == null ? 0L : off.longValue());
        }
        call.resolve(buildStatusObject());
    }

    @PluginMethod
    public void startReader(PluginCall call) {
        NfcAdapter adapter = NfcAdapter.getDefaultAdapter(getContext());
        if (adapter == null) {
            call.reject("Urządzenie nie ma modułu NFC.");
            return;
        }
        if (!adapter.isEnabled()) {
            call.reject("NFC jest wyłączone w ustawieniach Androida.");
            return;
        }
        if (getActivity() == null) {
            call.reject("Brak aktywnego okna.");
            return;
        }

        int flags = NfcAdapter.FLAG_READER_NFC_A
            | NfcAdapter.FLAG_READER_NFC_B
            | NfcAdapter.FLAG_READER_NFC_F
            | NfcAdapter.FLAG_READER_NFC_V;

        getActivity().runOnUiThread(() -> {
            adapter.enableReaderMode(getActivity(), this::onTagDiscovered, flags, null);
            readerActive = true;
            JSObject res = new JSObject();
            res.put("active", true);
            call.resolve(res);
        });
    }

    @PluginMethod
    public void stopReader(PluginCall call) {
        disableReaderInternal();
        JSObject res = new JSObject();
        res.put("active", false);
        call.resolve(res);
    }

    @PluginMethod
    public void openNfcSettings(PluginCall call) {
        if (getActivity() != null) {
            Intent intent = new Intent(Settings.ACTION_NFC_SETTINGS);
            getActivity().startActivity(intent);
        }
        call.resolve();
    }

    /** Otwiera adres w przeglądarce (np. „Moja karta” w APT iD do połączenia karty). */
    @PluginMethod
    public void openUrl(PluginCall call) {
        Intent i = new Intent(Intent.ACTION_VIEW, android.net.Uri.parse(call.getString("url", "https://aptid.pl")));
        i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        getContext().startActivity(i);
        call.resolve();
    }

    /** Aktualizacja z serwera APT iD: pobranie .apk i systemowe okno „Zaktualizować aplikację?”. */
    @PluginMethod
    public void installUpdate(PluginCall call) {
        String url = call.getString("url", "");
        Context ctx = getContext();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && !ctx.getPackageManager().canRequestPackageInstalls()) {
            Intent perm = new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                android.net.Uri.parse("package:" + ctx.getPackageName()));
            perm.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            ctx.startActivity(perm);
            call.reject("Zezwól aplikacji APT Karta na instalowanie aplikacji i dotknij „Zaktualizuj” jeszcze raz.");
            return;
        }
        new Thread(() -> {
            try {
                java.io.File dir = new java.io.File(ctx.getCacheDir(), "updates");
                dir.mkdirs();
                java.io.File out = new java.io.File(dir, "apt-karta.apk");
                java.net.HttpURLConnection c = (java.net.HttpURLConnection) new java.net.URL(url).openConnection();
                c.setConnectTimeout(15000);
                c.setReadTimeout(60000);
                if (c.getResponseCode() != 200) throw new java.io.IOException("HTTP " + c.getResponseCode());
                try (java.io.InputStream in = c.getInputStream(); java.io.FileOutputStream fo = new java.io.FileOutputStream(out)) {
                    byte[] buf = new byte[65536];
                    int n;
                    while ((n = in.read(buf)) > 0) fo.write(buf, 0, n);
                }
                android.net.Uri uri = androidx.core.content.FileProvider.getUriForFile(ctx, ctx.getPackageName() + ".fileprovider", out);
                Intent i = new Intent(Intent.ACTION_VIEW);
                i.setDataAndType(uri, "application/vnd.android.package-archive");
                i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
                ctx.startActivity(i);
                call.resolve();
            } catch (Exception e) {
                call.reject("Nie udało się pobrać aktualizacji. Sprawdź internet i spróbuj ponownie.");
            }
        }).start();
    }

    @PluginMethod
    public void setMaxBrightness(PluginCall call) {
        Boolean max = call.getBoolean("max", false);
        if (getActivity() != null) {
            getActivity().runOnUiThread(() -> {
                WindowManager.LayoutParams lp = getActivity().getWindow().getAttributes();
                lp.screenBrightness = (max != null && max) ? 1.0f : WindowManager.LayoutParams.BRIGHTNESS_OVERRIDE_NONE;
                getActivity().getWindow().setAttributes(lp);
                call.resolve();
            });
            return;
        }
        call.resolve();
    }

    private void disableReaderInternal() {
        readerActive = false;
        if (getActivity() == null) return;
        NfcAdapter adapter = NfcAdapter.getDefaultAdapter(getContext());
        if (adapter != null) {
            getActivity().runOnUiThread(() -> {
                try {
                    adapter.disableReaderMode(getActivity());
                } catch (Exception ignored) {
                    // ignore if activity already paused/destroyed
                }
            });
        }
    }

    private void onTagDiscovered(Tag tag) {
        String uid = toHex(tag.getId());
        JSArray techs = new JSArray();
        for (String t : tag.getTechList()) {
            int dot = t.lastIndexOf('.');
            techs.put(dot >= 0 ? t.substring(dot + 1) : t);
        }

        String ndefText = null;
        String apduCode = null;
        String error = null;

        // 1) Próba odczytu standardowego rekordu NDEF
        Ndef ndef = Ndef.get(tag);
        if (ndef != null) {
            try {
                ndef.connect();
                NdefMessage msg = ndef.getNdefMessage();
                if (msg != null) {
                    ndefText = extractNdefText(msg);
                }
            } catch (Exception e) {
                error = "NDEF: " + e.getMessage();
            } finally {
                try {
                    ndef.close();
                } catch (Exception ignored) {}
            }
        }

        // 2) Próba dedykowanego APDU APT2 (IsoDep)
        IsoDep isoDep = IsoDep.get(tag);
        if (isoDep != null) {
            try {
                isoDep.connect();
                isoDep.setTimeout(1500);
                byte[] selResp = isoDep.transceive(SELECT_APT_AID);
                if (isOk(selResp)) {
                    byte[] dataResp = isoDep.transceive(GET_DATA_APT);
                    if (isOk(dataResp) && dataResp.length > 2) {
                        apduCode = new String(Arrays.copyOf(dataResp, dataResp.length - 2), StandardCharsets.UTF_8);
                    }
                }
            } catch (Exception e) {
                if (ndefText == null) {
                    error = "IsoDep: " + e.getMessage();
                }
            } finally {
                try {
                    isoDep.close();
                } catch (Exception ignored) {}
            }
        }

        JSObject ev = new JSObject();
        ev.put("uid", uid);
        ev.put("techs", techs);
        ev.put("ndefText", ndefText);
        ev.put("apduCode", apduCode);
        ev.put("error", error);
        ev.put("timestamp", System.currentTimeMillis());
        vibrateSuccess();
        notifyListeners("nfcTagRead", ev);
    }

    @SuppressWarnings("deprecation")
    private void vibrateSuccess() {
        try {
            Vibrator vibrator;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                VibratorManager vm = (VibratorManager) getContext().getSystemService(Context.VIBRATOR_MANAGER_SERVICE);
                vibrator = vm != null ? vm.getDefaultVibrator() : null;
            } else {
                vibrator = (Vibrator) getContext().getSystemService(Context.VIBRATOR_SERVICE);
            }
            if (vibrator == null || !vibrator.hasVibrator()) return;
            long[] timings = new long[] { 0, 70, 50, 130 };
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                vibrator.vibrate(VibrationEffect.createWaveform(timings, -1));
            } else {
                vibrator.vibrate(timings, -1);
            }
        } catch (Exception ignored) {
            // ignore vibration failures on restricted devices
        }
    }

    private JSObject buildStatusObject() {
        NfcAdapter adapter = NfcAdapter.getDefaultAdapter(getContext());
        boolean hce = getContext().getPackageManager().hasSystemFeature(PackageManager.FEATURE_NFC_HOST_CARD_EMULATION);

        JSObject obj = new JSObject();
        obj.put("supported", adapter != null);
        obj.put("enabled", adapter != null && adapter.isEnabled());
        obj.put("hceSupported", hce);
        obj.put("hceEnabled", AptNfcStore.isEnabled(getContext()));
        obj.put("readerActive", readerActive);
        obj.put("currentCode", AptNfcStore.getCode(getContext()));
        obj.put("tapCount", AptNfcStore.getTapCount(getContext()));
        obj.put("lastTapAt", AptNfcStore.getLastTapAt(getContext()));
        obj.put("lastCommand", AptNfcStore.getLastCommand(getContext()));
        obj.put("online", isNetworkOnline());
        return obj;
    }

    private void emitNetwork() {
        emitNetwork(isNetworkOnline());
    }

    private void emitNetwork(boolean online) {
        JSObject ev = new JSObject();
        ev.put("online", online);
        notifyListeners("networkChange", ev);
    }

    private boolean isNetworkOnline() {
        if (connectivityManager == null) return false;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            Network active = connectivityManager.getActiveNetwork();
            if (active == null) return false;
            NetworkCapabilities caps = connectivityManager.getNetworkCapabilities(active);
            return caps != null && caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET);
        }
        android.net.NetworkInfo info = connectivityManager.getActiveNetworkInfo();
        return info != null && info.isConnected();
    }

    private static boolean isOk(byte[] resp) {
        return resp != null
            && resp.length >= 2
            && resp[resp.length - 2] == (byte) 0x90
            && resp[resp.length - 1] == (byte) 0x00;
    }

    private static String extractNdefText(NdefMessage msg) {
        for (NdefRecord r : msg.getRecords()) {
            if (r.getTnf() == NdefRecord.TNF_WELL_KNOWN && Arrays.equals(r.getType(), NdefRecord.RTD_TEXT)) {
                byte[] payload = r.getPayload();
                if (payload.length > 0) {
                    int langLen = payload[0] & 0x3F;
                    if (1 + langLen <= payload.length) {
                        return new String(payload, 1 + langLen, payload.length - 1 - langLen, StandardCharsets.UTF_8);
                    }
                }
            }
            if (r.getTnf() == NdefRecord.TNF_MIME_MEDIA || r.getTnf() == NdefRecord.TNF_WELL_KNOWN) {
                return new String(r.getPayload(), StandardCharsets.UTF_8);
            }
        }
        return null;
    }

    private static String toHex(byte[] bytes) {
        if (bytes == null) return "";
        StringBuilder sb = new StringBuilder(bytes.length * 2);
        for (byte b : bytes) {
            sb.append(String.format("%02X", b & 0xFF));
        }
        return sb.toString();
    }
}
