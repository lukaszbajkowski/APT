package pl.apt.karta.proto;

import android.nfc.cardemulation.HostApduService;
import android.os.Bundle;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;

/**
 * Emulacja karty pracownika APT przez NFC HCE:
 * 1) NFC Forum Type-4 Tag (NDEF AID D2760000850101) — zwraca rekord tekstowy NDEF z kodem APT2.<numer>.<hmac>.
 * 2) Dedykowany AID APT (F04150543243415244) — zwraca sam ciąg UTF-8 APT2... na SELECT/GET DATA/READ BINARY.
 */
public class AptCardHceService extends HostApduService {

    private static final byte[] SW_OK = new byte[] { (byte) 0x90, (byte) 0x00 };
    private static final byte[] SW_NOT_FOUND = new byte[] { (byte) 0x6A, (byte) 0x82 };
    private static final byte[] SW_CONDITIONS_NOT_SATISFIED = new byte[] { (byte) 0x69, (byte) 0x85 };
    private static final byte[] SW_INS_NOT_SUPPORTED = new byte[] { (byte) 0x6D, (byte) 0x00 };

    private static final byte[] AID_NDEF = new byte[] {
        (byte) 0xD2, (byte) 0x76, (byte) 0x00, (byte) 0x00, (byte) 0x85, (byte) 0x01, (byte) 0x01
    };
    private static final byte[] AID_APT = new byte[] {
        (byte) 0xF0, (byte) 0x41, (byte) 0x50, (byte) 0x54, (byte) 0x32,
        (byte) 0x43, (byte) 0x41, (byte) 0x52, (byte) 0x44
    };
    private static final byte[] FILE_CC = new byte[] { (byte) 0xE1, (byte) 0x03 };
    private static final byte[] FILE_NDEF = new byte[] { (byte) 0xE1, (byte) 0x04 };

    // Capability Container (15 bajtów): Type 4 Tag v2.0, max NDEF = 1024 bajty, tylko odczyt
    private static final byte[] CC_BYTES = new byte[] {
        0x00, 0x0F,
        0x20,
        0x00, (byte) 0xFF,
        0x00, (byte) 0xFF,
        0x04, 0x06,
        (byte) 0xE1, 0x04,
        0x04, 0x00,
        0x00,
        (byte) 0xFF
    };

    private enum Selected {
        NONE,
        NDEF_APP,
        CC_FILE,
        NDEF_FILE,
        APT_APP
    }

    private Selected selected = Selected.NONE;

    @Override
    public byte[] processCommandApdu(byte[] apdu, Bundle extras) {
        if (apdu == null || apdu.length < 4) {
            return SW_NOT_FOUND;
        }
        if (!AptNfcStore.isEnabled(this)) {
            return SW_CONDITIONS_NOT_SATISFIED;
        }

        String code = AptNfcStore.getCode(this);
        if (code == null || code.isEmpty()) {
            code = "APT2.0.NOCODE";
        }

        int cla = apdu[0] & 0xFF;
        int ins = apdu[1] & 0xFF;
        int p1 = apdu[2] & 0xFF;
        int p2 = apdu[3] & 0xFF;

        // SELECT (INS = 0xA4)
        if (cla == 0x00 && ins == 0xA4) {
            if (apdu.length < 5) return SW_NOT_FOUND;
            int lc = apdu[4] & 0xFF;
            if (apdu.length < 5 + lc) return SW_NOT_FOUND;
            byte[] data = Arrays.copyOfRange(apdu, 5, 5 + lc);

            if (p1 == 0x04 && Arrays.equals(data, AID_NDEF)) {
                selected = Selected.NDEF_APP;
                return SW_OK;
            }
            if (p1 == 0x04 && Arrays.equals(data, AID_APT)) {
                selected = Selected.APT_APP;
                return SW_OK;
            }
            if (p1 == 0x00 && (p2 == 0x0C || p2 == 0x00) && (selected == Selected.NDEF_APP || selected == Selected.CC_FILE || selected == Selected.NDEF_FILE)) {
                if (Arrays.equals(data, FILE_CC)) {
                    selected = Selected.CC_FILE;
                    return SW_OK;
                }
                if (Arrays.equals(data, FILE_NDEF)) {
                    selected = Selected.NDEF_FILE;
                    return SW_OK;
                }
            }
            selected = Selected.NONE;
            return SW_NOT_FOUND;
        }

        // READ BINARY (INS = 0xB0)
        if (cla == 0x00 && ins == 0xB0) {
            int offset = (p1 << 8) | p2;
            int le = apdu.length >= 5 ? (apdu[4] & 0xFF) : 0;
            if (le == 0) le = 256;

            if (selected == Selected.CC_FILE) {
                return sliceWithOk(CC_BYTES, offset, le);
            }
            if (selected == Selected.NDEF_FILE) {
                byte[] ndefFile = buildNdefFile(code);
                if (offset <= 2 && le > 2) {
                    AptNfcStore.recordTap(this, code, "NDEF READ (" + toHex(apdu) + ")");
                }
                return sliceWithOk(ndefFile, offset, le);
            }
            if (selected == Selected.APT_APP) {
                byte[] payload = code.getBytes(StandardCharsets.UTF_8);
                if (offset == 0) {
                    AptNfcStore.recordTap(this, code, "APT READ (" + toHex(apdu) + ")");
                }
                return sliceWithOk(payload, offset, le);
            }
            return SW_NOT_FOUND;
        }

        // GET DATA dla dedykowanego AID APT (80 CA 00 00 [00])
        if ((cla == 0x80 || cla == 0x00) && ins == 0xCA && selected == Selected.APT_APP) {
            byte[] payload = code.getBytes(StandardCharsets.UTF_8);
            AptNfcStore.recordTap(this, code, "APT GET_DATA (" + toHex(apdu) + ")");
            return concat(payload, SW_OK);
        }

        return SW_INS_NOT_SUPPORTED;
    }

    @Override
    public void onDeactivated(int reason) {
        selected = Selected.NONE;
    }

    private static byte[] buildNdefFile(String text) {
        byte[] textBytes = text.getBytes(StandardCharsets.UTF_8);
        byte[] langBytes = "pl".getBytes(StandardCharsets.US_ASCII);
        int payloadLen = 1 + langBytes.length + textBytes.length;

        // NDEF Short Text Record: [D1, 01, payloadLen, 54 ('T'), statusByte, lang..., text...]
        byte[] record = new byte[4 + payloadLen];
        record[0] = (byte) 0xD1;
        record[1] = 0x01;
        record[2] = (byte) (payloadLen & 0xFF);
        record[3] = 0x54;
        record[4] = (byte) (langBytes.length & 0x3F);
        System.arraycopy(langBytes, 0, record, 5, langBytes.length);
        System.arraycopy(textBytes, 0, record, 5 + langBytes.length, textBytes.length);

        byte[] file = new byte[2 + record.length];
        file[0] = (byte) ((record.length >> 8) & 0xFF);
        file[1] = (byte) (record.length & 0xFF);
        System.arraycopy(record, 0, file, 2, record.length);
        return file;
    }

    private static byte[] sliceWithOk(byte[] data, int offset, int le) {
        if (offset >= data.length) {
            return SW_OK;
        }
        int end = Math.min(data.length, offset + le);
        byte[] slice = Arrays.copyOfRange(data, offset, end);
        return concat(slice, SW_OK);
    }

    private static byte[] concat(byte[] a, byte[] b) {
        byte[] out = new byte[a.length + b.length];
        System.arraycopy(a, 0, out, 0, a.length);
        System.arraycopy(b, 0, out, a.length, b.length);
        return out;
    }

    private static String toHex(byte[] bytes) {
        StringBuilder sb = new StringBuilder(bytes.length * 2);
        for (byte value : bytes) {
            sb.append(String.format("%02X", value & 0xFF));
        }
        return sb.toString();
    }
}
