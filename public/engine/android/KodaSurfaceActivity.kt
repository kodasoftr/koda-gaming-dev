package com.koda.engine

import android.app.Activity
import android.content.Context
import android.hardware.Sensor
import android.hardware.SensorEvent
import android.hardware.SensorEventListener
import android.hardware.SensorManager
import android.os.Bundle
import android.view.MotionEvent
import android.view.Surface
import android.view.SurfaceHolder
import android.view.SurfaceView
import android.view.WindowManager

/**
 * Camada Kotlin ultra-fina para Android Studio.
 * Responsabilidade exclusiva: ciclo de vida Android, SurfaceView, Touch/Sensores
 * e entrega do Surface (ANativeWindow*) para o motor C++20 renderizar via Vulkan/GLES 3.2.
 */
class KodaSurfaceActivity : Activity(), SurfaceHolder.Callback2, SensorEventListener {

    private lateinit var renderSurfaceView: SurfaceView
    private lateinit var sensorManager: SensorManager
    private var accelerometer: Sensor? = null
    private var nativeHandle: Long = 0L

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)

        nativeHandle = nativeCreateEngine(assets)

        renderSurfaceView = SurfaceView(this).apply {
            holder.addCallback(this@KodaSurfaceActivity)
            isFocusable = true
            isFocusableInTouchMode = true
        }
        setContentView(renderSurfaceView)

        sensorManager = getSystemService(Context.SENSOR_SERVICE) as SensorManager
        accelerometer = sensorManager.getDefaultSensor(Sensor.TYPE_ACCELEROMETER)
    }

    override fun surfaceCreated(holder: SurfaceHolder) {
        // Envia o Surface ao C++ -> ANativeWindow_fromSurface -> Vulkan/OpenGL ES 3.2
        nativeOnSurfaceCreated(nativeHandle, holder.surface)
    }

    override fun surfaceChanged(holder: SurfaceHolder, format: Int, width: Int, height: Int) {
        nativeOnSurfaceResized(nativeHandle, width, height)
    }

    override fun surfaceDestroyed(holder: SurfaceHolder) {
        nativeOnSurfaceDestroyed(nativeHandle)
    }

    override fun surfaceRedrawNeeded(holder: SurfaceHolder) = Unit

    override fun onResume() {
        super.onResume()
        accelerometer?.let {
            sensorManager.registerListener(this, it, SensorManager.SENSOR_DELAY_GAME)
        }
        nativeOnResume(nativeHandle)
    }

    override fun onPause() {
        super.onPause()
        sensorManager.unregisterListener(this)
        nativeOnPause(nativeHandle)
    }

    override fun onDestroy() {
        nativeDestroyEngine(nativeHandle)
        nativeHandle = 0L
        super.onDestroy()
    }

    override fun onTouchEvent(event: MotionEvent): Boolean {
        val actionMasked = event.actionMasked
        val pointerIndex = event.actionIndex
        val pointerId = event.getPointerId(pointerIndex)
        nativeOnTouchEvent(
            nativeHandle,
            actionMasked,
            pointerId,
            event.getX(pointerIndex),
            event.getY(pointerIndex)
        )
        return true
    }

    override fun onSensorChanged(event: SensorEvent) {
        if (event.sensor.type == Sensor.TYPE_ACCELEROMETER) {
            nativeOnAccelerometer(nativeHandle, event.values[0], event.values[1], event.values[2])
        }
    }

    override fun onAccuracyChanged(sensor: Sensor?, accuracy: Int) = Unit

    private external fun nativeCreateEngine(assetManager: android.content.res.AssetManager): Long
    private external fun nativeOnSurfaceCreated(enginePtr: Long, surface: Surface)
    private external fun nativeOnSurfaceResized(enginePtr: Long, width: Int, height: Int)
    private external fun nativeOnSurfaceDestroyed(enginePtr: Long)
    private external fun nativeOnResume(enginePtr: Long)
    private external fun nativeOnPause(enginePtr: Long)
    private external fun nativeDestroyEngine(enginePtr: Long)
    private external fun nativeOnTouchEvent(enginePtr: Long, action: Int, pointerId: Int, x: Float, y: Float)
    private external fun nativeOnAccelerometer(enginePtr: Long, x: Float, y: Float, z: Float)

    companion object {
        init {
            System.loadLibrary("KodaAndroidRuntime")
        }
    }
}
