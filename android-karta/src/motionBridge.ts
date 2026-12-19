import { registerPlugin, type PluginListenerHandle } from "@capacitor/core";
import { isNativeAndroid } from "./nfcBridge";

export interface TiltEvent {
  x: number; // -1..1 (lewo/prawo)
  y: number; // -1..1 (góra/dół)
}

export interface AptMotionPlugin {
  start(): Promise<{ available: boolean }>;
  stop(): Promise<void>;
  addListener(eventName: "tilt", listenerFunc: (event: TiltEvent) => void): Promise<PluginListenerHandle>;
}

const NativeAptMotion = registerPlugin<AptMotionPlugin>("AptMotion");

export const AptMotion: AptMotionPlugin = isNativeAndroid
  ? NativeAptMotion
  : {
      async start() {
        return { available: false };
      },
      async stop() {
        return;
      },
      async addListener() {
        return { remove: async () => undefined };
      },
    };
