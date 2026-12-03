package me.interdo.weave

import android.app.NotificationManager
import android.content.Context
import android.content.Intent
import androidx.test.core.app.ActivityScenario
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit

@RunWith(AndroidJUnit4::class)
class AndroidShellTest {
    private val instrumentation = InstrumentationRegistry.getInstrumentation()
    private val context get() = instrumentation.targetContext

    private fun evaluate(scenario: ActivityScenario<MainActivity>, script: String): String {
        val latch = CountDownLatch(1)
        var result = ""
        scenario.onActivity { activity -> activity.webView.evaluateJavascript(script) { result = it; latch.countDown() } }
        check(latch.await(10, TimeUnit.SECONDS)) { "JavaScript did not respond" }
        return result
    }

    private fun awaitValue(scenario: ActivityScenario<MainActivity>, script: String, expected: String = "true") {
        val deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(15)
        do {
            if (evaluate(scenario, script) == expected) return
            android.os.SystemClock.sleep(100)
        } while (System.nanoTime() < deadline)
        assertEquals(expected, evaluate(scenario, script))
    }

    private fun ready(scenario: ActivityScenario<MainActivity>) {
        awaitValue(scenario, "typeof S !== 'undefined' && !!window.__weaveSecrets && document.readyState === 'complete'")
    }

    @Test fun bundledAppLoadsInSecureContextWithNativeDefaults() {
        ActivityScenario.launch(MainActivity::class.java).use { scenario ->
            ready(scenario)
            assertEquals("true", evaluate(scenario, "isSecureContext && !!crypto.subtle"))
            assertEquals("\"development\"", evaluate(scenario, "CONFIG.version"))
            assertEquals("\"public\"", evaluate(scenario, "CONFIG.mode"))
            assertEquals("\"off\"", evaluate(scenario, "DEFAULTS.uploadBackend"))
            assertEquals("\"\"", evaluate(scenario, "document.querySelector('#cHost').value"))
            assertEquals("true", evaluate(scenario, "document.querySelector('#cRemember').parentElement.textContent.includes('Android Keystore')"))
            assertEquals("\"none\"", evaluate(scenario, "getComputedStyle(document.querySelector('#appUpdateRow')).display"))
            assertEquals("true", evaluate(scenario, "document.querySelector('#connectionDetails').textContent !== 'JavaScript has not initialized.'"))
        }
    }

    @Test fun passwordsRoundTripThroughBridgeAndMigrateOutOfLocalStorage() {
        ActivityScenario.launch(MainActivity::class.java).use { scenario ->
            ready(scenario)
            evaluate(scenario, """
                window.secretResult = null;
                (async () => {
                  const saved = {host:'android-shell-test.invalid',port:'9000',remember:true,password:'test-password-α'};
                  const migrated = await loadPassword(saved);
                  const loaded = await __weaveSecrets.get('android-shell-test.invalid:9000');
                  window.secretResult = migrated === loaded && loaded === 'test-password-α' && !('password' in store.get('conn', {}));
                  await __weaveSecrets.del('android-shell-test.invalid:9000');
                  store.del('conn');
                })().catch(() => {window.secretResult = false});
            """.trimIndent())
            awaitValue(scenario, "window.secretResult === true && !store.get('conn', null)")
        }
    }

    @Test fun nativeBridgeIsUnavailableToOtherOrigins() {
        ActivityScenario.launch(MainActivity::class.java).use { scenario ->
            ready(scenario)
            scenario.onActivity { it.webView.loadDataWithBaseURL("https://untrusted.invalid/", "<html><body>External origin test</body></html>", "text/html", "UTF-8", null) }
            awaitValue(scenario, "location.origin === 'https://untrusted.invalid' && document.readyState === 'complete'")
            assertEquals("\"undefined\"", evaluate(scenario, "typeof window.weaveAndroid"))
        }
    }

    @Test fun keystoreEncryptsAtRestAndAuthenticatesTheAccount() {
        val secrets = NativeSecrets(context)
        val preferences = context.getSharedPreferences("relay-secrets", Context.MODE_PRIVATE)
        val a = "test-a.invalid:9000"
        val b = "test-b.invalid:9000"
        try {
            secrets.set(a, "secret-for-account-a")
            secrets.set(b, "secret-for-account-b")
            assertEquals("secret-for-account-a", secrets.get(a))
            assertFalse(preferences.all.values.any { it.toString().contains("secret-for-account") })
            val before = preferences.all.toMap()
            secrets.set(a, "secret-for-account-a")
            assertNotEquals(before, preferences.all) // Fresh IV for each write.
            val entries = preferences.all.entries.toList()
            assertEquals(2, entries.size)
            preferences.edit().putString(entries[0].key, entries[1].value as String).commit()
            val failed = runCatching { secrets.get(a); secrets.get(b) }.isFailure
            assertTrue("Swapping ciphertext between accounts must fail authentication", failed)
        } finally { secrets.delete(a); secrets.delete(b) }
    }

    @Test fun nativeBackClosesDrawerAndNotificationsOpenTheirBuffer() {
        instrumentation.uiAutomation.grantRuntimePermission(context.packageName, android.Manifest.permission.POST_NOTIFICATIONS)
        ActivityScenario.launch(MainActivity::class.java).use { scenario ->
            ready(scenario)
            lateinit var launchIntent: Intent
            scenario.onActivity { launchIntent = Intent(it.intent) }
            try {
                evaluate(scenario, """
                    for (const id of ['android-test-one','android-test-two']) {
                      const b = makeBuffer({id,number:id.endsWith('one')?1:2,name:id,short_name:id,type:'formatted',local_variables:{}});
                      b.lazy = false; b.nicksLoaded = true; S.buffers.set(id,b);
                    }
                    showScreen('chat'); activate('android-test-one'); openDrawer('#sidebar');
                """.trimIndent())
                awaitValue(scenario, "anyOverlayOpen()")
                scenario.onActivity { it.onBackPressedDispatcher.onBackPressed() }
                awaitValue(scenario, "!anyOverlayOpen()")
                evaluate(scenario, "window.__weaveAndroidResume()")
                awaitValue(scenario, "Notification.permission === 'granted'")
                evaluate(scenario, "new Notification('Android shell test',{body:'Test notification',tag:'weave-android-test-two'})")
                val manager = context.getSystemService(NotificationManager::class.java)
                val deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(10)
                while (manager.activeNotifications.none { it.tag == "weave-android-test-two" } && System.nanoTime() < deadline) android.os.SystemClock.sleep(100)
                val note = manager.activeNotifications.single { it.tag == "weave-android-test-two" }
                note.notification.contentIntent.send()
                awaitValue(scenario, "S.active === 'android-test-two'")
                evaluate(scenario, "new Notification('Test',{tag:'weave-android-test-two'}).close()")
            } finally {
                // ActivityScenario matches lifecycle events against its launch
                // intent. Restore it after exercising a notification's intent.
                scenario.onActivity { it.intent = launchIntent }
            }
        }
        managerCleanup()
    }

    private fun managerCleanup() { context.getSystemService(NotificationManager::class.java).cancelAll() }
}
