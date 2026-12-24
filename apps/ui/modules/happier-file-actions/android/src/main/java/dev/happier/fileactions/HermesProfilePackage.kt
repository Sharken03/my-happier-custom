package dev.happier.fileactions

import android.app.Application
import android.content.Context
import android.util.Log
import com.facebook.hermes.instrumentation.HermesSamplingProfiler
import expo.modules.core.interfaces.ApplicationLifecycleListener
import expo.modules.core.interfaces.Package
import java.io.File

/**
 * Diagnostic build only: starts the Hermes sampling profiler before the JS runtime exists, so a
 * trace covers the whole app start. It runs only when the marker file
 * `hermes-profile-on-start` is in the app's external files folder.
 */
class HermesProfilePackage : Package {
  override fun createApplicationLifecycleListeners(context: Context): List<ApplicationLifecycleListener> =
    listOf(object : ApplicationLifecycleListener {
      override fun onCreate(application: Application) {
        val dir = application.getExternalFilesDir(null) ?: return
        if (!File(dir, "hermes-profile-on-start").exists()) return
        HermesSamplingProfiler.enable()
        Log.i("HappierHermesProfile", "sampling profiler started with the app")
      }
    })
}
