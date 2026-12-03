package me.interdo.weave

import androidx.test.core.app.ActivityScenario
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import okhttp3.mockwebserver.Dispatcher
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import okhttp3.mockwebserver.RecordedRequest
import okhttp3.mockwebserver.SocketPolicy
import okhttp3.tls.HandshakeCertificates
import okhttp3.tls.HeldCertificate
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import java.io.ByteArrayOutputStream
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit

/** Local real servers deliberately omit CORS headers. No public host receives test data. */
@RunWith(AndroidJUnit4::class)
class NativeNetworkTest {
    private fun evaluate(scenario: ActivityScenario<MainActivity>, script: String): String {
        val latch = CountDownLatch(1)
        var result = ""
        scenario.onActivity { it.webView.evaluateJavascript(script) { value -> result = value; latch.countDown() } }
        check(latch.await(10, TimeUnit.SECONDS)) { "JavaScript did not respond" }
        return result
    }

    private fun awaitValue(scenario: ActivityScenario<MainActivity>, script: String) {
        val deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(20)
        do {
            if (evaluate(scenario, script) == "true") return
            android.os.SystemClock.sleep(100)
        } while (System.nanoTime() < deadline)
        assertEquals(script, "true", evaluate(scenario, script))
    }

    private fun ready(scenario: ActivityScenario<MainActivity>) {
        awaitValue(scenario, "document.readyState === 'complete' && typeof networkFetch === 'function' && !!window.__weaveNetwork")
    }

    private fun asyncScript(scenario: ActivityScenario<MainActivity>, script: String) {
        evaluate(scenario, "window.networkResult = null; window.networkError = null; (async()=>{$script})().then(value=>{window.networkResult=value}).catch(error=>{window.networkError=String(error)})")
        awaitValue(scenario, "window.networkResult !== null || window.networkError !== null")
        assertEquals("null", evaluate(scenario, "window.networkError"))
        assertEquals("true", evaluate(scenario, "window.networkResult"))
    }

    @Test fun nativeHttpHandlesNoCorsErrorsRedirectsAndCancellation() {
        MockWebServer().use { server ->
            server.start()
            ActivityScenario.launch(MainActivity::class.java).use { scenario ->
                ready(scenario)
                val base = server.url("/").toString()
                server.enqueue(MockResponse().setResponseCode(404).setBody("missing"))
                asyncScript(scenario, "const response = await networkFetch('${base}missing'); return response.status===404 && !response.ok && await response.text()==='missing';")
                server.takeRequest(5, TimeUnit.SECONDS)!!

                server.enqueue(MockResponse().setResponseCode(303).setHeader("Location", "/final"))
                server.enqueue(MockResponse().setBody("redirected"))
                asyncScript(scenario, "const response = await networkFetch('${base}redirect',{method:'POST',body:'body'}); return response.ok && response.url==='${base}final' && await response.text()==='redirected';")
                assertEquals("POST", server.takeRequest(5, TimeUnit.SECONDS)!!.method)
                val redirected = server.takeRequest(5, TimeUnit.SECONDS)!!
                assertEquals("GET", redirected.method)
                assertNull(redirected.getHeader("Content-Type"))

                server.enqueue(MockResponse().setBody("slow").setBodyDelay(5, TimeUnit.SECONDS))
                asyncScript(scenario, "const controller=new AbortController();const request=networkFetch('${base}slow',{signal:controller.signal});setTimeout(()=>controller.abort(),100);try{await request;return false}catch(error){return error.name==='AbortError'}")
                server.takeRequest(5, TimeUnit.SECONDS)!!
                asyncScript(scenario, "for(const url of ['file:///etc/passwd','content://private/secret','https://user:password@example.com/','https://example.com/#private-key']){try{await networkFetch(url);return false}catch{}}return true;")
            }
        }
    }

    @Test fun redirectsStripAuthorizationAcrossOrigins() {
        MockWebServer().use { first -> MockWebServer().use { second ->
            first.start(); second.start()
            first.enqueue(MockResponse().setResponseCode(302).setHeader("Location", second.url("/final")))
            second.enqueue(MockResponse().setBody("ok"))
            ActivityScenario.launch(MainActivity::class.java).use { scenario ->
                ready(scenario)
                asyncScript(scenario, "const response=await networkFetch('${first.url("/")}',{headers:{Authorization:'Basic private'}});return response.ok;")
                assertEquals("Basic private", first.takeRequest(5, TimeUnit.SECONDS)!!.getHeader("Authorization"))
                assertNull(second.takeRequest(5, TimeUnit.SECONDS)!!.getHeader("Authorization"))
            }
        } }
    }

    @Test fun jirafeauUploadsBinaryChunksWithProgressWithoutCors() {
        val received = ByteArrayOutputStream()
        var initBody = ""
        MockWebServer().use { server ->
            server.dispatcher = object : Dispatcher() {
                override fun dispatch(request: RecordedRequest): MockResponse {
                    return when (request.requestUrl!!.query) {
                        "get_capacity" -> MockResponse().setBody("65536")
                        "get_maximal_upload_size" -> MockResponse().setBody("10")
                        "get_version" -> MockResponse().setBody("4.6.0")
                        "init_async" -> { initBody = request.body.readUtf8(); MockResponse().setBody("reference\ncode") }
                        "push_async" -> {
                            val bytes = request.body.readByteArray()
                            val boundary = request.getHeader("Content-Type")!!.substringAfter("boundary=")
                            val header = bytes.indexOfSequence("name=\"data\"".toByteArray())
                            val start = bytes.indexOfSequence("\r\n\r\n".toByteArray(), header) + 4
                            val end = bytes.indexOfSequence(("\r\n--" + boundary).toByteArray(), start)
                            synchronized(received) { received.write(bytes, start, end - start) }
                            MockResponse().setBody("code")
                        }
                        "end_async" -> MockResponse().setBody("filehash\ndelete-token")
                        else -> MockResponse().setResponseCode(404)
                    }
                }
            }
            server.start()
            ActivityScenario.launch(MainActivity::class.java).use { scenario ->
                ready(scenario)
                asyncScript(scenario, """
                    settings.uploadUrl='${server.url("/")}'; settings.uploadPassword='upload-password'; settings.uploadTime='day';
                    const bytes=Uint8Array.from({length:300000},(_,i)=>i%256);
                    const up={file:new File([bytes],'mobile-α.bin',{type:'application/octet-stream'}),cancelled:false};
                    let progress=0; const original=setUploadProgress;setUploadProgress=(_,value)=>{progress=Math.max(progress,value)};
                    try{const result=await jirafeauUpload(up);return result.url.includes('h=filehash') && progress>=bytes.length && !!result.deleteUrl}
                    finally{setUploadProgress=original}
                """.trimIndent())
                assertArrayEquals(ByteArray(300000) { (it % 256).toByte() }, received.toByteArray())
                assertTrue(initBody.contains("upload-password"))
                assertTrue(initBody.contains("mobile-α.bin"))
            }
        }
    }

    @Test fun privateBinSendsCiphertextAndKeepsKeyInFragment() {
        MockWebServer().use { server ->
            server.enqueue(MockResponse().setHeader("Content-Type", "application/json").setBody("""{"status":0,"id":"abcdef0123456789"}"""))
            server.start()
            ActivityScenario.launch(MainActivity::class.java).use { scenario ->
                ready(scenario)
                asyncScript(scenario, """
                    const b=makeBuffer({id:'paste-test',name:'paste-test',type:'formatted',local_variables:{}});b.lazy=false;S.buffers.set(b.id,b);S.active=b.id;
                    settings.privatebinUrl='${server.url("/privatebin/")}';$('#input').value='PRIVATE ORIGINAL PASTE\nsecond line';
                    await uploadLongPaste();window.pasteLink=$('#input').value;
                    return /^http:.*\?abcdef0123456789#[1-9A-HJ-NP-Za-km-z]+${'$'}/.test(window.pasteLink);
                """.trimIndent())
                val request = server.takeRequest(5, TimeUnit.SECONDS)!!
                val body = request.body.readUtf8()
                val payload = JSONObject(body)
                assertEquals("POST", request.method)
                assertEquals("JSONHttpRequest", request.getHeader("X-Requested-With"))
                assertEquals(2, payload.getInt("v"))
                assertFalse(body.contains("PRIVATE ORIGINAL PASTE"))
                assertTrue(payload.getString("ct").isNotBlank())
                val link = evaluate(scenario, "window.pasteLink").trim('"')
                assertFalse(body.contains(link.substringAfter('#')))
                assertFalse(request.path!!.contains('#'))
                evaluate(scenario, "for(const key of Object.keys(drafts))delete drafts[key];store.del('drafts');store.del('lastBuffer')")
            }
        }
    }

    @Test fun nativeTlsRejectsUntrustedCertificates() {
        val certificate = HeldCertificate.Builder().commonName("localhost").addSubjectAlternativeName("localhost").build()
        val certificates = HandshakeCertificates.Builder().heldCertificate(certificate).build()
        MockWebServer().use { server ->
            server.useHttps(certificates.sslSocketFactory(), false)
            server.enqueue(MockResponse().setBody("must not be read")); server.start()
            ActivityScenario.launch(MainActivity::class.java).use { scenario ->
                ready(scenario)
                asyncScript(scenario, "try{await networkFetch('${server.url("/")}');return false}catch{return isSecureContext && !!crypto.subtle}")
            }
        }
    }

    @Test fun nativeRelayAuthenticatesOverPlainWebSocketAndClosesCleanly() {
        MockWebServer().use { server ->
            server.enqueue(MockResponse().setBody("""{"password_hash_algo":"sha256"}"""))
            server.enqueue(MockResponse().setHeader("Sec-WebSocket-Protocol", "api.weechat").withWebSocketUpgrade(object : WebSocketListener() {
                override fun onMessage(webSocket: WebSocket, text: String) { webSocket.send(text) }
                override fun onClosing(webSocket: WebSocket, code: Int, reason: String) { webSocket.close(code, reason) }
            }))
            server.start()
            ActivityScenario.launch(MainActivity::class.java).use { scenario ->
                ready(scenario)
                asyncScript(scenario, """
                    onConnected=()=>{S.everConnected=true};
                    await connect({host:'127.0.0.1',port:'${server.port}',path:'/api',tls:false,password:'relay-password',auth:'auto'},{userInitiated:true});
                    return await new Promise((resolve,reject)=>{
                      const ws=S.ws;ws.onerror=()=>reject(new Error('socket error'));ws.onopen=()=>{
                        S.connected=true;ws.onmessage=event=>{if(event.data==='hello relay'){ws.onclose=event=>resolve(event.code===1000 && event.wasClean);ws.close(1000)}};ws.send('hello relay');
                      };
                    });
                """.trimIndent())
                val handshake = server.takeRequest(5, TimeUnit.SECONDS)!!
                assertEquals("/api/handshake", handshake.path)
                val upgrade = server.takeRequest(5, TimeUnit.SECONDS)!!
                assertEquals(MainActivity.APP_ORIGIN, upgrade.getHeader("Origin"))
                val protocols = upgrade.getHeader("Sec-WebSocket-Protocol")!!
                assertTrue(protocols.contains("base64url.bearer.authorization.weechat."))
                assertFalse(protocols.contains("relay-password"))
                evaluate(scenario, "S.ws=null;S.connected=false;S.everConnected=false;clearTimeout(S.connectTimer)")
            }
        }
    }

    @Test fun websocketCancellationDuringConnectReachesClosed() {
        MockWebServer().use { server ->
            server.enqueue(MockResponse().setSocketPolicy(SocketPolicy.NO_RESPONSE)); server.start()
            ActivityScenario.launch(MainActivity::class.java).use { scenario ->
                ready(scenario)
                asyncScript(scenario, "return await new Promise(resolve=>{const ws=networkSocket('${server.url("/").toString().replace("http:", "ws:")}');ws.onclose=()=>resolve(ws.readyState===3);ws.close()});")
            }
        }
    }

    @Test fun liveJirafeauUploadAndDelete() {
        val base = InstrumentationRegistry.getArguments().getString("liveUploadUrl")
        org.junit.Assume.assumeTrue(base in setOf("https://files.nixsec.se/", "https://files.interdo.me/"))
        ActivityScenario.launch(MainActivity::class.java).use { scenario ->
            ready(scenario)
            asyncScript(scenario, """
                settings.uploadUrl='$base';settings.uploadPassword='';settings.uploadTime='minute';settings.uploadOneTime=false;
                window.liveUpload=null;window.liveDeleted=false;
                window.browserCorsBlocked=false;try{await fetch('${base}script.php?get_version')}catch{window.browserCorsBlocked=true}
                const text='Weave Android native networking verification — synthetic test content. '+crypto.randomUUID();
                const up={file:new File([text],'weave-android-verification.txt',{type:'text/plain'}),cancelled:false};
                let progress=0;const original=setUploadProgress;setUploadProgress=(_,value)=>{progress=Math.max(progress,value)};
                try{
                  window.liveUpload=await jirafeauUpload(up);
                  const download=new URL(liveUpload.url);download.hash='';
                  const response=await networkFetch(download.href);
                  if(!response.ok || await response.text()!==text)throw new Error('Uploaded content did not match');
                  const removed=await networkFetch(liveUpload.deleteUrl,{method:'POST',body:new URLSearchParams({do_delete:'1'})});
                  if(!removed.ok)throw new Error('Cleanup request failed');
                  const check=await networkFetch(download.href);
                  const remaining=await check.text();
                  window.liveDeleted=remaining!==text;
                  return liveDeleted && progress>=up.file.size;
                }finally{
                  setUploadProgress=original;
                  if(window.liveUpload && !window.liveDeleted){await networkFetch(liveUpload.deleteUrl,{method:'POST',body:new URLSearchParams({do_delete:'1'})}).catch(()=>{});}
                }
            """.trimIndent())
            println("Live Jirafeau ${android.net.Uri.parse(base).host}: content verified, test file deleted; browser CORS blocked=" + evaluate(scenario, "window.browserCorsBlocked"))
        }
    }

    private fun ByteArray.indexOfSequence(value: ByteArray, start: Int = 0): Int {
        for (index in start..size - value.size) if (value.indices.all { this[index + it] == value[it] }) return index
        error("Multipart delimiter not found")
    }
}
