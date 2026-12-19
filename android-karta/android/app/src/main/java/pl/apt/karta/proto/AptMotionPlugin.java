package pl.apt.karta.proto;

import android.content.Context;
import android.hardware.Sensor;
import android.hardware.SensorEvent;
import android.hardware.SensorEventListener;
import android.hardware.SensorManager;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "AptMotion")
public class AptMotionPlugin extends Plugin implements SensorEventListener {

    private SensorManager sensorManager;
    private Sensor activeSensor;
    private boolean listeningRequested = false;

    private final float[] rotationMatrix = new float[9];
    private final float[] orientation = new float[3];

    private boolean hasBaseline = false;
    private float basePitch = 0f;
    private float baseRoll = 0f;
    private long lastEmitMs = 0L;

    @Override
    public void load() {
        super.load();
        sensorManager = (SensorManager) getContext().getSystemService(Context.SENSOR_SERVICE);
        if (sensorManager != null) {
            activeSensor = sensorManager.getDefaultSensor(Sensor.TYPE_GAME_ROTATION_VECTOR);
            if (activeSensor == null) {
                activeSensor = sensorManager.getDefaultSensor(Sensor.TYPE_ROTATION_VECTOR);
            }
            if (activeSensor == null) {
                activeSensor = sensorManager.getDefaultSensor(Sensor.TYPE_ACCELEROMETER);
            }
        }
    }

    @PluginMethod
    public void start(PluginCall call) {
        listeningRequested = true;
        hasBaseline = false;
        registerSensor();
        JSObject res = new JSObject();
        res.put("available", activeSensor != null);
        call.resolve(res);
    }

    @PluginMethod
    public void stop(PluginCall call) {
        listeningRequested = false;
        unregisterSensor();
        call.resolve();
    }

    @Override
    protected void handleOnResume() {
        super.handleOnResume();
        if (listeningRequested) {
            hasBaseline = false;
            registerSensor();
        }
    }

    @Override
    protected void handleOnPause() {
        unregisterSensor();
        super.handleOnPause();
    }

    @Override
    protected void handleOnDestroy() {
        listeningRequested = false;
        unregisterSensor();
        super.handleOnDestroy();
    }

    private void registerSensor() {
        if (sensorManager != null && activeSensor != null) {
            sensorManager.unregisterListener(this);
            sensorManager.registerListener(this, activeSensor, SensorManager.SENSOR_DELAY_GAME);
        }
    }

    private void unregisterSensor() {
        if (sensorManager != null) {
            sensorManager.unregisterListener(this);
        }
    }

    @Override
    public void onSensorChanged(SensorEvent event) {
        long now = System.currentTimeMillis();
        if (now - lastEmitMs < 32L) {
            return;
        }
        lastEmitMs = now;

        float pitch;
        float roll;

        if (event.sensor.getType() == Sensor.TYPE_ACCELEROMETER) {
            float ax = event.values[0];
            float ay = event.values[1];
            float az = event.values[2];
            roll = (float) Math.atan2(ax, Math.sqrt(ay * ay + az * az));
            pitch = (float) Math.atan2(-ay, Math.sqrt(ax * ax + az * az));
        } else {
            SensorManager.getRotationMatrixFromVector(rotationMatrix, event.values);
            SensorManager.getOrientation(rotationMatrix, orientation);
            pitch = orientation[1];
            roll = orientation[2];
        }

        if (!hasBaseline) {
            basePitch = pitch;
            baseRoll = roll;
            hasBaseline = true;
        } else {
            // Powolna adaptacja punktu odniesienia do naturalnego chwytu dłoni
            basePitch += (pitch - basePitch) * 0.015f;
            baseRoll += (roll - baseRoll) * 0.015f;
        }

        float maxAngle = 0.36f; // ~20 stopni pełnego wychylenia
        float normX = clamp((roll - baseRoll) / maxAngle, -1f, 1f);
        float normY = clamp((pitch - basePitch) / maxAngle, -1f, 1f);

        JSObject data = new JSObject();
        data.put("x", normX);
        data.put("y", normY);
        notifyListeners("tilt", data);
    }

    @Override
    public void onAccuracyChanged(Sensor sensor, int accuracy) {}

    private static float clamp(float v, float min, float max) {
        return Math.max(min, Math.min(max, v));
    }
}
