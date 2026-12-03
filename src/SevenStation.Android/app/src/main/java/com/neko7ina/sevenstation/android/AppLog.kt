package com.neko7ina.sevenstation.android

import android.content.Context
import android.util.Log
import java.io.File
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

/**
 * The few lines that matter, kept on disk.
 *
 * A release build cannot read its own logcat, so when a phone in the field cannot connect there is
 * nothing to look at. Everything written here is meant to be handed back by the user: connection
 * decisions, tunnel failures, page errors - never the token, which is why callers pass URLs
 * without the query string.
 */
object AppLog {
    private const val TAG = "SevenStation"
    private const val FILE_NAME = "app.log"
    private const val MAX_BYTES = 256 * 1024

    private var dir: File? = null

    fun init(context: Context) {
        val logs = File(context.applicationContext.filesDir, "logs")
        logs.mkdirs()
        dir = logs
        i("app", "started, version ${version(context)}")
    }

    fun i(tag: String, message: String) {
        Log.i(TAG, "$tag: $message")
        write("I", tag, message)
    }

    fun w(tag: String, message: String) {
        Log.w(TAG, "$tag: $message")
        write("W", tag, message)
    }

    /** The file to hand out; empty (but existing) when nothing was written yet. */
    fun file(): File? {
        val current = dir?.let { File(it, FILE_NAME) } ?: return null
        if (!current.exists()) {
            current.parentFile?.mkdirs()
            runCatching { current.createNewFile() }
        }
        return current
    }

    private fun write(level: String, tag: String, message: String) {
        val folder = dir ?: return
        val file = File(folder, FILE_NAME)
        val line = "${stamp()} $level/$tag: $message\n"
        runCatching {
            synchronized(this) {
                if (file.length() > MAX_BYTES) {
                    val old = File(folder, "$FILE_NAME.1")
                    old.delete()
                    file.renameTo(old)
                }
                file.appendText(line)
            }
        }
    }

    private fun stamp(): String =
        SimpleDateFormat("MM-dd HH:mm:ss.SSS", Locale.US).format(Date())

    private fun version(context: Context): String = runCatching {
        context.packageManager.getPackageInfo(context.packageName, 0).versionName
    }.getOrNull().orEmpty()
}
