package com.darcy.dac

import android.annotation.SuppressLint
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.hardware.usb.UsbConstants
import android.hardware.usb.UsbDevice
import android.hardware.usb.UsbEndpoint
import android.hardware.usb.UsbInterface
import android.hardware.usb.UsbManager
import android.os.Build
import android.os.Bundle
import android.webkit.JavascriptInterface
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.appcompat.app.AppCompatActivity
import androidx.webkit.WebViewAssetLoader

class MainActivity : AppCompatActivity() {

    companion object {
        private const val ACTION_USB_PERMISSION = "com.darcy.dac.USB_PERMISSION"
        private const val KTMICRO_VID = 0x31b2
        private const val KZ_C04_PID = 0x0313
        private const val HID_INTERFACE_NUM = 3
        private const val HID_REPORT_DESC_LEN = 70
        private const val EP_PACKET_SIZE = 16
    }

    private lateinit var usbManager: UsbManager
    private lateinit var webView: WebView

    private val usbReceiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context, intent: Intent) {
            if (intent.action == ACTION_USB_PERMISSION) {
                val granted = intent.getBooleanExtra(UsbManager.EXTRA_PERMISSION_GRANTED, false)
                runOnUiThread {
                    webView.evaluateJavascript(
                        "window.dispatchEvent(new CustomEvent('darcy-usb-permission',{detail:{granted:$granted}}));",
                        null
                    )
                }
            }
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        usbManager = getSystemService(Context.USB_SERVICE) as UsbManager

        val filter = IntentFilter(ACTION_USB_PERMISSION)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            registerReceiver(usbReceiver, filter, Context.RECEIVER_NOT_EXPORTED)
        } else {
            registerReceiver(usbReceiver, filter)
        }

        val assetLoader = WebViewAssetLoader.Builder()
            .addPathHandler("/assets/", WebViewAssetLoader.AssetsPathHandler(this))
            .build()

        webView = WebView(this).apply {
            setBackgroundColor(0xFF090C10.toInt())
            settings.javaScriptEnabled = true
            settings.domStorageEnabled = true
            settings.allowFileAccess = false
            addJavascriptInterface(DarcyAndroidBridge(), "DarcyAndroid")
            webViewClient = object : WebViewClient() {
                override fun shouldInterceptRequest(
                    view: WebView,
                    request: WebResourceRequest
                ): WebResourceResponse? = assetLoader.shouldInterceptRequest(request.url)
            }
        }

        setContentView(webView)
        webView.loadUrl("https://appassets.androidplatform.net/assets/www/index.html")
    }

    override fun onDestroy() {
        try {
            unregisterReceiver(usbReceiver)
        } catch (_: IllegalArgumentException) {
        }
        webView.destroy()
        super.onDestroy()
    }

    private fun findDacDevice(): UsbDevice? {
        val list = usbManager.deviceList.values
        return list.firstOrNull { it.vendorId == KTMICRO_VID && it.productId == KZ_C04_PID }
            ?: list.firstOrNull { it.vendorId == KTMICRO_VID }
    }

    private fun findHidInterface(device: UsbDevice): UsbInterface? {
        for (i in 0 until device.interfaceCount) {
            val iface = device.getInterface(i)
            if (iface.id == HID_INTERFACE_NUM || iface.interfaceClass == UsbConstants.USB_CLASS_HID) {
                return iface
            }
        }
        return null
    }

    private fun bytesToHex(bytes: ByteArray, length: Int = bytes.size): String =
        bytes.take(length).joinToString(" ") { "%02X".format(it) }

    private fun hexToBytes(hex: String): ByteArray {
        val clean = hex.replace("0x", "", ignoreCase = true).replace(Regex("[^0-9a-fA-F]"), "")
        val padded = if (clean.length % 2 == 1) "0$clean" else clean
        return ByteArray(padded.length / 2) { i ->
            padded.substring(i * 2, i * 2 + 2).toInt(16).toByte()
        }
    }

    inner class DarcyAndroidBridge {

        @JavascriptInterface
        fun isAvailable(): Boolean = true

        @JavascriptInterface
        fun getDeviceStatus(): String {
            val dev = findDacDevice() ?: return "No KTMicro (31b2) USB device detected"
            val vid = "%04X".format(dev.vendorId)
            val pid = "%04X".format(dev.productId)
            val perm = if (usbManager.hasPermission(dev)) "permission OK" else "permission required"
            return "${dev.productName ?: "USB Audio"} ($vid:$pid, ${dev.interfaceCount} ifaces, $perm)"
        }

        @JavascriptInterface
        fun requestPermission() {
            val dev = findDacDevice() ?: return
            if (usbManager.hasPermission(dev)) return
            val flags = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                PendingIntent.FLAG_MUTABLE
            } else {
                0
            }
            val pi = PendingIntent.getBroadcast(
                this@MainActivity,
                0,
                Intent(ACTION_USB_PERMISSION).setPackage(packageName),
                flags
            )
            usbManager.requestPermission(dev, pi)
        }

        @JavascriptInterface
        fun readReportDescriptor(): String {
            val dev = findDacDevice() ?: return "ERR: No KTMicro (31b2) device connected"
            if (!usbManager.hasPermission(dev)) {
                requestPermission()
                return "ERR: Grant USB permission and tap Connect again"
            }
            val conn = usbManager.openDevice(dev) ?: return "ERR: Could not open USB device"
            return try {
                val iface = findHidInterface(dev)
                if (iface != null) conn.claimInterface(iface, true)
                val buf = ByteArray(HID_REPORT_DESC_LEN)
                // Standard USB GET_DESCRIPTOR (0x06) for HID Report Descriptor (0x2200) on Interface 3
                val len = conn.controlTransfer(
                    0x81,
                    0x06,
                    0x2200,
                    iface?.id ?: HID_INTERFACE_NUM,
                    buf,
                    buf.size,
                    1000
                )
                if (iface != null) conn.releaseInterface(iface)
                if (len <= 0) "ERR: controlTransfer returned $len"
                else bytesToHex(buf, len)
            } finally {
                conn.close()
            }
        }

        @JavascriptInterface
        fun sendPacket(hex: String): String {
            val dev = findDacDevice() ?: return "ERR: No KTMicro (31b2) device connected"
            if (!usbManager.hasPermission(dev)) {
                requestPermission()
                return "ERR: Grant USB permission first"
            }
            val iface = findHidInterface(dev) ?: return "ERR: HID Interface 3 not found"
            var epOut: UsbEndpoint? = null
            var epIn: UsbEndpoint? = null
            for (i in 0 until iface.endpointCount) {
                val ep = iface.getEndpoint(i)
                if (ep.direction == UsbConstants.USB_DIR_OUT) epOut = ep
                if (ep.direction == UsbConstants.USB_DIR_IN) epIn = ep
            }
            if (epOut == null) return "ERR: EP OUT not found on Interface ${iface.id}"

            val tx = hexToBytes(hex)
            if (tx.isEmpty()) return "ERR: Empty payload"
            val conn = usbManager.openDevice(dev) ?: return "ERR: Could not open USB device"
            return try {
                if (!conn.claimInterface(iface, true)) {
                    return "ERR: Could not claim Interface ${iface.id}"
                }
                val sent = conn.bulkTransfer(epOut, tx, tx.size.coerceAtMost(EP_PACKET_SIZE), 500)
                if (sent < 0) {
                    conn.releaseInterface(iface)
                    return "ERR: OUT transfer failed ($sent)"
                }
                val rxHex = if (epIn != null) {
                    val rxBuf = ByteArray(EP_PACKET_SIZE)
                    val got = conn.bulkTransfer(epIn, rxBuf, rxBuf.size, 300)
                    if (got > 0) bytesToHex(rxBuf, got) else ""
                } else {
                    ""
                }
                conn.releaseInterface(iface)
                rxHex
            } finally {
                conn.close()
            }
        }
    }
}
