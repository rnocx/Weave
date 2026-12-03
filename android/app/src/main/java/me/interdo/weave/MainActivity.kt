package me.interdo.weave

import android.Manifest
import android.annotation.SuppressLint
import android.content.ActivityNotFoundException
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Color
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Process
import android.view.ViewGroup
import android.view.ContextMenu
import android.view.View
import android.webkit.RenderProcessGoneDetail
import android.webkit.SslErrorHandler
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.net.http.SslError
import android.widget.FrameLayout
import android.widget.TextView
import android.widget.Toast
import androidx.activity.ComponentActivity
import androidx.activity.OnBackPressedCallback
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import androidx.webkit.JavaScriptReplyProxy
import androidx.webkit.WebViewAssetLoader
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import org.json.JSONObject
import java.io.ByteArrayInputStream
import java.util.concurrent.Executors

class MainActivity : ComponentActivity() {
    private lateinit var root: FrameLayout
    internal lateinit var webView: WebView
        private set
    private lateinit var notifications: NativeNotifications
    private lateinit var secrets: NativeSecrets
    private lateinit var network: NativeNetwork
    private val secretWorker = Executors.newSingleThreadExecutor()
    private var fileCallback: ValueCallback<Array<Uri>>? = null
    private var permissionReply: ((String) -> Unit)? = null
    private var pageReady = false
    private var pendingBuffer: String? = null
    private var rendererGone = false

    private val notificationPermission = registerForActivityResult(ActivityResultContracts.RequestPermission()) {
        permissionReply?.invoke(notifications.permission())
        permissionReply = null
    }
    private val filePicker = registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { result ->
        val uris = if (result.resultCode == RESULT_OK) {
            WebChromeClient.FileChooserParams.parseResult(result.resultCode, result.data)
                ?.filter(::isReadableDocument)?.toTypedArray()
        } else null
        fileCallback?.onReceiveValue(uris?.takeIf { it.isNotEmpty() })
        fileCallback = null
    }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        notifications = NativeNotifications(this)
        secrets = NativeSecrets(this)
        network = NativeNetwork(this)
        pendingBuffer = intent.getStringExtra(NativeNotifications.EXTRA_BUFFER)
        root = FrameLayout(this).apply { setBackgroundColor(Color.rgb(17, 19, 24)) }
        setContentView(root)
        ViewCompat.setOnApplyWindowInsetsListener(root) { view, insets ->
            val safe = insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout() or WindowInsetsCompat.Type.ime())
            view.setPadding(safe.left, safe.top, safe.right, safe.bottom)
            WindowInsetsCompat.CONSUMED
        }
        webView = WebView(this)
        root.addView(webView, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
        if (!WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) {
            showFailure("Update Android System WebView to use Weave.")
            return
        }
        WebView.setWebContentsDebuggingEnabled(BuildConfig.DEBUG)
        webView.setBackgroundColor(Color.rgb(17, 19, 24))
        webView.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            allowFileAccess = false
            allowContentAccess = false
            mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
            javaScriptCanOpenWindowsAutomatically = false
            mediaPlaybackRequiresUserGesture = true
            setSupportMultipleWindows(false)
        }
        val assets = WebViewAssetLoader.Builder()
            .addPathHandler("/assets/", WebViewAssetLoader.AssetsPathHandler(this)).build()
        webView.webViewClient = object : WebViewClient() {
            override fun onPageStarted(view: WebView, url: String, favicon: android.graphics.Bitmap?) {
                pageReady = false
                network.reset()
            }
            override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? {
                if (request.url.host != ASSET_HOST) return null
                val packaged = request.url.path in setOf("/assets/index.html", "/assets/weave.css", "/assets/weave.js", "/assets/NativeBridge.js", "/assets/android.css")
                if (packaged && request.method == "GET") assets.shouldInterceptRequest(request.url)?.let { return it }
                return WebResourceResponse(
                    "text/plain", "UTF-8", 404, "Not Found", emptyMap(), ByteArrayInputStream(byteArrayOf())
                )
            }
            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                if (isAppPage(request.url)) return false
                if (request.isForMainFrame) openExternal(request.url.toString())
                return true
            }
            override fun onReceivedSslError(view: WebView, handler: SslErrorHandler, error: SslError) {
                handler.cancel() // Never bypass certificate validation, including for relay requests.
            }
            override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
                rendererGone = true
                network.reset()
                pageReady = false
                root.removeView(view)
                view.destroy()
                showFailure("Weave's web renderer stopped. Tap to reopen.") { recreate() }
                return true
            }
        }
        webView.webChromeClient = object : WebChromeClient() {
            override fun onShowFileChooser(view: WebView, callback: ValueCallback<Array<Uri>>, params: FileChooserParams): Boolean {
                fileCallback?.onReceiveValue(null)
                fileCallback = callback
                val types = params.acceptTypes.filter { it.contains('/') }.toTypedArray()
                val picker = Intent(Intent.ACTION_OPEN_DOCUMENT).apply {
                    addCategory(Intent.CATEGORY_OPENABLE)
                    type = types.singleOrNull() ?: "*/*"
                    if (types.size > 1) putExtra(Intent.EXTRA_MIME_TYPES, types)
                    putExtra(Intent.EXTRA_ALLOW_MULTIPLE, params.mode == FileChooserParams.MODE_OPEN_MULTIPLE)
                    addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                }
                try { filePicker.launch(picker) } catch (_: ActivityNotFoundException) {
                    fileCallback?.onReceiveValue(null); fileCallback = null
                    toast("No file picker is available")
                }
                return true
            }
        }
        webView.setDownloadListener { url, _, _, _, _ -> openExternal(url) }
        registerForContextMenu(webView)
        // The bridge is only injected into the bundled HTTPS origin. Replies
        // are tied to the calling frame; no Java objects are exposed to pages.
        if (WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) {
            WebViewCompat.addWebMessageListener(webView, "weaveAndroid", setOf(APP_ORIGIN)) { _, message, origin, mainFrame, reply ->
                if (mainFrame && origin.toString() == APP_ORIGIN) handleMessage(message.data, reply)
            }
        }
        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                if (rendererGone) { moveTaskToBack(true); return }
                webView.evaluateJavascript("window.__weaveAndroidBack ? window.__weaveAndroidBack() : false") { handled ->
                    if (handled != "true") moveTaskToBack(true)
                }
            }
        })
        webView.loadUrl(APP_URL)
    }

    private fun isAppPage(uri: Uri): Boolean = uri.scheme == "https" && uri.host == ASSET_HOST &&
        uri.port == -1 && uri.path == "/assets/index.html"

    private fun isReadableDocument(uri: Uri): Boolean = uri.scheme == "content" &&
        uri.authority?.startsWith(packageName) == false &&
        checkUriPermission(uri, Process.myPid(), Process.myUid(), Intent.FLAG_GRANT_READ_URI_PERMISSION) == PackageManager.PERMISSION_GRANTED

    override fun onCreateContextMenu(menu: ContextMenu, view: View, info: ContextMenu.ContextMenuInfo?) {
        super.onCreateContextMenu(menu, view, info)
        val hit = webView.hitTestResult
        if (hit.type !in setOf(WebView.HitTestResult.SRC_ANCHOR_TYPE, WebView.HitTestResult.SRC_IMAGE_ANCHOR_TYPE)) return
        val link = hit.extra ?: return
        if (Uri.parse(link).scheme?.lowercase() !in setOf("https", "http", "mailto")) return
        menu.add("Open link").setOnMenuItemClickListener { openExternal(link); true }
        menu.add("Copy link").setOnMenuItemClickListener {
            getSystemService(ClipboardManager::class.java).setPrimaryClip(ClipData.newPlainText("Link", link)); true
        }
        menu.add("Share link").setOnMenuItemClickListener {
            startActivity(Intent.createChooser(Intent(Intent.ACTION_SEND).apply {
                type = "text/plain"; putExtra(Intent.EXTRA_TEXT, link)
            }, "Share from Weave")); true
        }
    }

    private fun handleMessage(data: String?, reply: JavaScriptReplyProxy) {
        val message = try { JSONObject(data ?: return) } catch (_: Exception) { return }
        val id = message.optInt("id", -1)
        if (id < 1) return
        fun respond(result: Any? = null, error: String? = null) {
            if (isDestroyed || rendererGone) return
            val response = JSONObject().put("id", id)
            if (error == null) response.put("result", result ?: JSONObject.NULL) else response.put("error", error)
            if (WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) reply.postMessage(response.toString())
        }
        val type = message.optString("type")
        if (type in setOf("httpBody", "httpChunk", "httpSend", "httpCancel", "wsOpen", "wsSend", "wsClose")) {
            try {
                network.handle(message, { result, error -> respond(result, error) }, { event ->
                    if (!isDestroyed && !rendererGone && WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) {
                        reply.postMessage(JSONObject().put("network", event).toString())
                    }
                })
            } catch (_: Exception) { respond(error = "Invalid native network request") }
            return
        }
        if (type in setOf("secretGet", "secretSet", "secretDelete")) {
            secretWorker.execute {
                try {
                    val account = message.getString("account")
                    val result = when (type) {
                        "secretGet" -> secrets.get(account)
                        "secretSet" -> secrets.set(account, message.getString("value")).let { true }
                        else -> secrets.delete(account).let { true }
                    }
                    runOnUiThread { respond(result) }
                } catch (_: Exception) { runOnUiThread { respond(error = "Could not access the saved relay password") } }
            }
            return
        }
        try {
            when (type) {
                "permissionStatus" -> respond(notifications.permission())
                "requestPermission" -> {
                    if (Build.VERSION.SDK_INT >= 33 && notifications.permission() != "granted") {
                        if (permissionReply != null) { respond(error = "A permission request is already open"); return }
                        notifications.markPermissionRequested()
                        permissionReply = { respond(it) }
                        notificationPermission.launch(Manifest.permission.POST_NOTIFICATIONS)
                    } else respond(notifications.permission())
                }
                "notify" -> { notifications.show(message.getString("tag"), message.getString("title"), message.optString("body")); respond(true) }
                "closeNotification" -> { notifications.close(message.getString("tag")); respond(true) }
                "openExternal" -> respond(openExternal(message.getString("url")))
                "share" -> {
                    val text = listOf(message.optString("text"), message.optString("url")).filter(String::isNotBlank).joinToString("\n")
                    require(text.isNotBlank() && text.length <= 100000)
                    startActivity(Intent.createChooser(Intent(Intent.ACTION_SEND).apply {
                        this.type = "text/plain"
                        putExtra(Intent.EXTRA_TEXT, text)
                        putExtra(Intent.EXTRA_SUBJECT, message.optString("title").take(200))
                    }, "Share from Weave"))
                    respond(true)
                }
                "theme" -> {
                    val color = Color.parseColor(message.getString("background"))
                    root.setBackgroundColor(color)
                    val controller = WindowInsetsControllerCompat(window, root)
                    controller.isAppearanceLightStatusBars = message.optBoolean("light")
                    controller.isAppearanceLightNavigationBars = message.optBoolean("light")
                    respond(true)
                }
                "ready" -> { pageReady = true; openPendingBuffer(); respond(true) }
                else -> respond(error = "Unknown Android action")
            }
        } catch (_: Exception) { respond(error = "Android could not complete this action") }
    }

    private fun openExternal(value: String): Boolean {
        val uri = Uri.parse(value)
        if (uri.scheme?.lowercase() !in setOf("https", "http", "mailto")) return false
        if (uri.host == ASSET_HOST) return false
        return try {
            startActivity(Intent(Intent.ACTION_VIEW, uri).addCategory(Intent.CATEGORY_BROWSABLE))
            true
        } catch (_: ActivityNotFoundException) { toast("No app can open this link"); false }
    }

    private fun openPendingBuffer() {
        val id = pendingBuffer ?: return
        if (!pageReady || rendererGone) return
        pendingBuffer = null
        webView.evaluateJavascript("window.__weaveAndroidOpenBuffer(${JSONObject.quote(id)})", null)
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        pendingBuffer = intent.getStringExtra(NativeNotifications.EXTRA_BUFFER)
        openPendingBuffer()
    }

    override fun onResume() {
        super.onResume()
        if (::webView.isInitialized && !rendererGone) {
            webView.onResume()
            if (pageReady) webView.evaluateJavascript("window.__weaveAndroidResume()", null)
        }
    }

    override fun onPause() {
        if (::webView.isInitialized && !rendererGone) webView.onPause()
        super.onPause()
    }

    override fun onDestroy() {
        fileCallback?.onReceiveValue(null)
        permissionReply = null
        secretWorker.shutdown()
        if (::network.isInitialized) network.close()
        if (::webView.isInitialized && !rendererGone) {
            root.removeView(webView)
            webView.destroy()
        }
        super.onDestroy()
    }

    private fun showFailure(message: String, retry: (() -> Unit)? = null) {
        root.removeAllViews()
        root.addView(TextView(this).apply {
            text = message; textSize = 18f; setTextColor(Color.WHITE)
            setPadding(32, 48, 32, 32)
            if (retry != null) setOnClickListener { retry() }
        })
    }

    private fun toast(message: String) { Toast.makeText(this, message, Toast.LENGTH_LONG).show() }

    companion object {
        const val ASSET_HOST = "appassets.androidplatform.net"
        const val APP_ORIGIN = "https://$ASSET_HOST"
        const val APP_URL = "$APP_ORIGIN/assets/index.html"
    }
}
