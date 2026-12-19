import { Capacitor, registerPlugin, type PluginListenerHandle } from "@capacitor/core";

export interface NfcStatus {
  supported: boolean;
  enabled: boolean;
  hceSupported: boolean;
  hceEnabled: boolean;
  readerActive: boolean;
  currentCode: string;
  tapCount: number;
  lastTapAt: number;
  lastCommand: string;
  online: boolean;
}

export interface NfcTapEvent {
  code: string;
  command: string;
  tapCount: number;
  timestamp: number;
}

export interface NfcTagReadEvent {
  uid: string;
  techs: string[];
  ndefText: string | null;
  apduCode: string | null;
  error: string | null;
  timestamp: number;
}

export interface AptNfcPlugin {
  getStatus(): Promise<NfcStatus>;
  setPayload(options: { code: string; enabled: boolean; key?: string; prefix?: string; number?: number; window?: number; offset?: number }): Promise<NfcStatus>;
  startReader(): Promise<{ active: boolean }>;
  stopReader(): Promise<{ active: boolean }>;
  openNfcSettings(): Promise<void>;
  setMaxBrightness(options: { max: boolean }): Promise<void>;
  installUpdate(options: { url: string }): Promise<void>;
  openUrl(options: { url: string }): Promise<void>;
  addListener(eventName: "nfcTap", listenerFunc: (event: NfcTapEvent) => void): Promise<PluginListenerHandle>;
  addListener(eventName: "nfcTagRead", listenerFunc: (event: NfcTagReadEvent) => void): Promise<PluginListenerHandle>;
  addListener(eventName: "networkChange", listenerFunc: (event: { online: boolean }) => void): Promise<PluginListenerHandle>;
  addListener(eventName: "nfcState", listenerFunc: (event: NfcStatus) => void): Promise<PluginListenerHandle>;
}

const NativeAptNfc = registerPlugin<AptNfcPlugin>("AptNfc");

// Bezpieczny stub na podgląd w przeglądarce desktopowej
let webState: NfcStatus = {
  supported: false,
  enabled: false,
  hceSupported: false,
  hceEnabled: true,
  readerActive: false,
  currentCode: "",
  tapCount: 0,
  lastTapAt: 0,
  lastCommand: "",
  online: true,
};

export const isNativeAndroid = Capacitor.isNativePlatform() && Capacitor.getPlatform() === "android";

export const AptNfc: AptNfcPlugin = isNativeAndroid
  ? NativeAptNfc
  : {
      async getStatus() {
        return { ...webState };
      },
      async setPayload({ code, enabled }) {
        webState = { ...webState, currentCode: code, hceEnabled: enabled };
        return { ...webState };
      },
      async startReader() {
        webState = { ...webState, readerActive: true };
        return { active: true };
      },
      async stopReader() {
        webState = { ...webState, readerActive: false };
        return { active: false };
      },
      async openNfcSettings() {
        return;
      },
      async setMaxBrightness() {
        return;
      },
      async installUpdate({ url }) {
        window.open(url, "_blank");
      },
      async openUrl({ url }) {
        window.open(url, "_blank");
      },
      async addListener() {
        return { remove: async () => undefined };
      },
    };
