package me.interdo.weave

import android.content.Context
import android.os.Handler
import android.os.Looper
import android.util.Base64
import okhttp3.Call
import okhttp3.HttpUrl
import okhttp3.HttpUrl.Companion.toHttpUrl
import okhttp3.MediaType.Companion.toMediaTypeOrNull
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import okio.BufferedSink
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.IOException
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit

/** HTTP and text WebSockets for the bundled page. No browser cookies or TLS overrides. */
class NativeNetwork(context: Context) {
    private val main = Handler(Looper.getMainLooper())
    private val worker = Executors.newFixedThreadPool(4)
    private val client = OkHttpClient.Builder()
        .followRedirects(false).followSslRedirects(false)
        .connectTimeout(15, TimeUnit.SECONDS).readTimeout(60, TimeUnit.SECONDS)
        .writeTimeout(60, TimeUnit.SECONDS).build()
    private val directory = File(context.cacheDir, "network-bodies").apply {
        mkdirs()
        listFiles()?.forEach { it.delete() } // Staging files left by process death.
    }
    private data class Transfer(val size: Long, val type: String?, val file: File,
        var written: Long = 0, var started: Boolean = false, @Volatile var call: Call? = null, @Volatile var cancelled: Boolean = false)
    private val transfers = ConcurrentHashMap<String, Transfer>()
    private val sockets = ConcurrentHashMap<String, WebSocket>()
    @Volatile private var closed = false

    private fun token(message: JSONObject): String = message.getString("requestId").also {
        require(Regex("[a-zA-Z0-9-]{1,80}").matches(it)) { "Invalid request identifier" }
    }

    private fun url(value: String, socket: Boolean = false): HttpUrl {
        val scheme = value.substringBefore(':').lowercase()
        require(scheme in if (socket) setOf("ws", "wss") else setOf("http", "https")) { "Unsupported network scheme" }
        val parsed = (if (socket) value.replaceFirst(Regex("^ws", RegexOption.IGNORE_CASE), "http") else value).toHttpUrl()
        require(parsed.username.isEmpty() && parsed.password.isEmpty()) { "URL credentials are not supported" }
        require(parsed.host != MainActivity.ASSET_HOST) { "The app asset origin is not a network destination" }
        require(parsed.fragment == null) { "URL fragments must stay on the device" }
        return parsed
    }

    /** Replies and events always return on the main thread through the calling frame's proxy. */
    fun handle(message: JSONObject, reply: (Any?, String?) -> Unit, event: (JSONObject) -> Unit) {
        val type = message.getString("type")
        val id = token(message)
        if (closed) { reply(null, "Native networking is closed"); return }
        fun respond(result: Any? = null, error: String? = null) { main.post { if (!closed) reply(result, error) } }
        fun emit(kind: String, fields: JSONObject = JSONObject()) {
            fields.put("requestId", id).put("kind", kind)
            main.post { if (!closed) event(fields) }
        }
        try {
            when (type) {
                "httpCancel" -> {
                    transfers.remove(id)?.let { transfer ->
                        transfer.cancelled = true
                        transfer.call?.cancel()
                        synchronized(transfer) { transfer.file.delete() }
                    }
                    respond(true)
                }
                "httpBody" -> {
                        require(transfers.size < 8 && !transfers.containsKey(id)) { "Too many active requests" }
                        val size = message.getLong("size")
                        require(size in 0..MAX_UPLOAD) { "Uploads must be at most 1 GiB per request" }
                        val transfer = Transfer(size, message.optString("contentType").takeIf(String::isNotEmpty), File.createTempFile("body-", ".tmp", directory))
                        check(transfers.putIfAbsent(id, transfer) == null)
                        respond(true)
                }
                "httpChunk" -> worker.execute {
                    try {
                        val transfer = transfers[id] ?: error("Upload was cancelled")
                        val encoded = message.getString("data")
                        require(encoded.length <= 350000)
                        val bytes = Base64.decode(encoded, Base64.NO_WRAP)
                        synchronized(transfer) {
                            check(!transfer.cancelled && !transfer.started && transfer.written + bytes.size <= transfer.size)
                            transfer.file.appendBytes(bytes)
                            transfer.written += bytes.size
                        }
                        respond(true)
                    } catch (_: Exception) { respond(error = "Could not stage the upload body") }
                }
                "httpSend" -> {
                    val target = url(message.getString("url"))
                    val method = message.optString("method", "GET").uppercase()
                    require(method in setOf("GET", "HEAD", "POST", "PUT", "PATCH", "DELETE"))
                    val headers = message.optJSONObject("headers") ?: JSONObject()
                    val transfer = transfers[id] ?: run {
                        require(transfers.size < 8)
                        Transfer(0, null, File.createTempFile("request-", ".tmp", directory))
                    }.also {
                        check(transfers.putIfAbsent(id, it) == null)
                    }
                    synchronized(transfer) {
                        check(!transfer.started && transfer.written == transfer.size && !transfer.cancelled)
                        transfer.started = true
                    }
                    require(method !in setOf("GET", "HEAD") || transfer.size == 0L)
                    worker.execute {
                        try {
                            var lastProgress = 0L
                            val body = if (method in setOf("GET", "HEAD")) null else object : RequestBody() {
                                override fun contentType() = transfer.type?.toMediaTypeOrNull()
                                override fun contentLength() = transfer.size
                                override fun writeTo(sink: BufferedSink) {
                                    transfer.file.inputStream().use { input ->
                                        val buffer = ByteArray(64 * 1024)
                                        var sent = 0L
                                        while (true) {
                                            if (transfer.cancelled) throw IOException("Cancelled")
                                            val count = input.read(buffer)
                                            if (count < 0) break
                                            sink.write(buffer, 0, count)
                                            sent += count
                                            val now = System.nanoTime()
                                            if (now - lastProgress > 100_000_000 || sent == transfer.size) {
                                                lastProgress = now
                                                emit("progress", JSONObject().put("loaded", sent).put("total", transfer.size))
                                            }
                                        }
                                    }
                                }
                            }
                            var request = Request.Builder().url(target).method(method, body).apply {
                                for (name in headers.keys()) {
                                    require(name.lowercase() !in setOf("host", "connection", "cookie", "content-length", "transfer-encoding", "origin"))
                                    header(name, headers.getString(name))
                                }
                            }.build()
                            var redirects = 0
                            while (true) {
                                if (transfer.cancelled) throw IOException("Cancelled")
                                val call = client.newCall(request)
                                transfer.call = call
                                call.timeout().timeout(if (transfer.size > 0) 30 * 60 else 60, TimeUnit.SECONDS)
                                if (transfer.cancelled) call.cancel()
                                val response = call.execute()
                                val location = response.header("Location")
                                if (response.code in setOf(301, 302, 303, 307, 308) && location != null) {
                                    val code = response.code
                                    response.close()
                                    require(++redirects <= 5) { "Too many redirects" }
                                    val next = url(request.url.resolve(location)?.toString() ?: error("Invalid redirect"))
                                    require(request.url.scheme != "https" || next.scheme == "https") { "TLS downgrade refused" }
                                    val sameOrigin = request.url.scheme == next.scheme && request.url.host == next.host && request.url.port == next.port
                                    val nextMethod = if (code == 303 && request.method != "HEAD" || code in setOf(301, 302) && request.method == "POST") "GET" else request.method
                                    require(sameOrigin || nextMethod in setOf("GET", "HEAD")) { "Cross-origin upload redirect refused" }
                                    request = request.newBuilder().url(next).apply {
                                        if (!sameOrigin) removeHeader("Authorization")
                                        if (nextMethod != request.method) { method(nextMethod, null); removeHeader("Content-Type") }
                                    }.build()
                                    continue
                                }
                                response.use {
                                    val data = it.body?.source()
                                    val bytes = okio.Buffer()
                                    if (data != null) while (true) {
                                        val count = data.read(bytes, 64 * 1024)
                                        if (count == -1L) break
                                        require(bytes.size <= MAX_RESPONSE) { "Server response is too large" }
                                    }
                                    val responseHeaders = JSONObject()
                                    it.headers.names().forEach { name -> if (!name.equals("set-cookie", true)) responseHeaders.put(name, it.headers.values(name).joinToString(", ")) }
                                    respond(JSONObject().put("status", it.code).put("headers", responseHeaders)
                                        .put("url", request.url.toString()).put("text", bytes.readString(it.body?.contentType()?.charset(Charsets.UTF_8) ?: Charsets.UTF_8)))
                                }
                                break
                            }
                        } catch (_: Exception) { respond(error = if (transfer.cancelled) "Request cancelled" else "Native request failed. Check the connection, server response and TLS certificate.") }
                        finally { transfers.remove(id, transfer); transfer.file.delete() }
                    }
                }
                "wsOpen" -> {
                    require(sockets.size < 4 && !sockets.containsKey(id))
                    val target = url(message.getString("url"), socket = true)
                    val protocols = message.optJSONArray("protocols") ?: JSONArray()
                    val names = (0 until protocols.length()).map { protocols.getString(it) }
                    require(names.distinct().size == names.size && names.all { Regex("[!#$%&'*+.^_`|~0-9a-zA-Z-]+").matches(it) })
                    val request = Request.Builder().url(target).apply {
                        if (names.isNotEmpty()) header("Sec-WebSocket-Protocol", names.joinToString(", "))
                        header("Origin", MainActivity.APP_ORIGIN)
                    }.build()
                    val socket = client.newWebSocket(request, object : WebSocketListener() {
                        override fun onOpen(webSocket: WebSocket, response: Response) {
                            val selected = response.header("Sec-WebSocket-Protocol", "")!!
                            if (selected.isNotEmpty() && selected !in names) { webSocket.cancel(); return }
                            emit("open", JSONObject().put("protocol", selected))
                        }
                        override fun onMessage(webSocket: WebSocket, text: String) { emit("message", JSONObject().put("data", text)) }
                        override fun onClosing(webSocket: WebSocket, code: Int, reason: String) { webSocket.close(code, reason) }
                        override fun onClosed(webSocket: WebSocket, code: Int, reason: String) {
                            sockets.remove(id, webSocket)
                            emit("close", JSONObject().put("code", code).put("reason", reason).put("wasClean", true))
                        }
                        override fun onFailure(webSocket: WebSocket, t: Throwable, response: Response?) {
                            sockets.remove(id, webSocket)
                            emit("error")
                            emit("close", JSONObject().put("code", 1006).put("reason", "Connection failed").put("wasClean", false))
                        }
                    })
                    sockets[id] = socket
                    respond(true)
                }
                "wsSend" -> { check(sockets[id]?.send(message.getString("data")) == true); respond(true) }
                "wsClose" -> {
                    val code = message.optInt("code", 1000)
                    require(code == 1000 || code in 3000..4999)
                    sockets[id]?.let { socket ->
                        if (message.optBoolean("connecting")) socket.cancel()
                        else socket.close(code, message.optString("reason"))
                    }
                    respond(true)
                }
                else -> respond(error = "Unknown network action")
            }
        } catch (_: Exception) { respond(error = "Invalid native network request") }
    }

    fun reset() {
        sockets.values.toList().forEach { it.cancel() }; sockets.clear()
        transfers.values.toList().forEach { transfer ->
            transfer.cancelled = true; transfer.call?.cancel()
            synchronized(transfer) { transfer.file.delete() }
        }
        transfers.clear()
    }

    fun close() {
        if (closed) return
        closed = true
        reset()
        // Closing an idle TLS socket can write a close-notify record. Keep it
        // off the activity thread just like requests and response reads.
        worker.execute { client.connectionPool.evictAll(); client.dispatcher.executorService.shutdown() }
        worker.shutdown()
    }

    private companion object {
        const val MAX_UPLOAD = 1024L * 1024 * 1024
        const val MAX_RESPONSE = 8L * 1024 * 1024
    }
}
