package com.loyaltyplus.kiosk.data

import io.ktor.client.HttpClient
import io.ktor.client.call.body
import io.ktor.client.engine.android.Android
import io.ktor.client.plugins.contentnegotiation.ContentNegotiation
import io.ktor.client.plugins.logging.LogLevel
import io.ktor.client.plugins.logging.Logging
import io.ktor.client.request.get
import io.ktor.client.request.parameter
import io.ktor.client.request.post
import io.ktor.client.request.setBody
import io.ktor.client.statement.bodyAsText
import io.ktor.http.ContentType
import io.ktor.http.contentType
import io.ktor.http.isSuccess
import io.ktor.serialization.kotlinx.json.json
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import java.security.SecureRandom
import java.security.cert.X509Certificate
import javax.net.ssl.HostnameVerifier
import javax.net.ssl.SSLContext
import javax.net.ssl.SSLSocketFactory
import javax.net.ssl.TrustManager
import javax.net.ssl.X509TrustManager

object KioskApi {

    private val json = Json { ignoreUnknownKeys = true; isLenient = true }

    private val client = HttpClient(Android) {
        install(ContentNegotiation) { json(json) }
        install(Logging) { level = LogLevel.BODY }
        engine {
            connectTimeout = 15_000
            socketTimeout = 15_000
            sslManager = { conn ->
                conn.sslSocketFactory = trustAllSslFactory()
                conn.hostnameVerifier = HostnameVerifier { _, _ -> true }
            }
        }
    }

    suspend fun connect(apiUrl: String, pairingCode: String): KioskConnectResponse {
        val base = normalizeBaseUrl(apiUrl)
        val response = client.get("$base/forms/kiosk/connect") {
            parameter("code", pairingCode.trim().uppercase())
        }
        if (!response.status.isSuccess()) {
            val body = response.bodyAsText()
            val message = try {
                json.parseToJsonElement(body).jsonObject["message"]?.jsonPrimitive?.content
                    ?: "HTTP ${response.status.value}"
            } catch (_: Exception) {
                "HTTP ${response.status.value}"
            }
            throw Exception(message)
        }
        return response.body()
    }

    suspend fun lookupCustomer(apiUrl: String, phone: String, pairingCode: String): CustomerDto {
        val base = normalizeBaseUrl(apiUrl)
        val response = client.get("$base/forms/kiosk/lookup-customer") {
            parameter("phone", phone.trim())
            parameter("code", pairingCode.trim().uppercase())
        }
        if (!response.status.isSuccess()) {
            val body = response.bodyAsText()
            val message = try {
                json.parseToJsonElement(body).jsonObject["message"]?.jsonPrimitive?.content
                    ?: "HTTP ${response.status.value}"
            } catch (_: Exception) {
                "HTTP ${response.status.value}"
            }
            throw Exception(message)
        }
        return response.body()
    }

    suspend fun submit(
        apiUrl: String,
        pairingCode: String,
        answers: List<AnswerDto>,
        customerName: String? = null,
        customerPhone: String? = null,
    ) {
        val base = normalizeBaseUrl(apiUrl)
        val response = client.post("$base/forms/kiosk/submit") {
            contentType(ContentType.Application.Json)
            setBody(
                KioskSubmitRequest(
                    pairingCode = pairingCode.uppercase(),
                    answers = answers,
                    customerName = customerName,
                    customerPhone = customerPhone,
                )
            )
        }
        if (!response.status.isSuccess()) {
            val body = response.bodyAsText()
            val message = try {
                json.parseToJsonElement(body).jsonObject["message"]?.jsonPrimitive?.content
                    ?: "HTTP ${response.status.value}"
            } catch (_: Exception) {
                "HTTP ${response.status.value}"
            }
            throw Exception(message)
        }
    }

    suspend fun pollPendingSurvey(apiUrl: String, pairingCode: String): PendingSurveyDto? {
        val base = normalizeBaseUrl(apiUrl)
        val response = client.get("$base/forms/kiosk/pending-survey") {
            parameter("code", pairingCode.trim().uppercase())
        }
        if (!response.status.isSuccess()) return null
        val body = response.bodyAsText()
        if (body.isBlank() || body == "null") return null
        return try { json.decodeFromString(PendingSurveyDto.serializer(), body) } catch (_: Exception) { null }
    }

    /**
     * Returns false only if the server confirms the device no longer exists or has no active
     * assignment. Returns true on any network/parse error so flaky wifi does NOT trigger a reset.
     */
    suspend fun checkStatus(apiUrl: String, pairingCode: String): Boolean {
        return try {
            val base = normalizeBaseUrl(apiUrl)
            val response = client.get("$base/forms/kiosk/status") {
                parameter("code", pairingCode.trim().uppercase())
            }
            if (!response.status.isSuccess()) return false
            json.parseToJsonElement(response.bodyAsText())
                .jsonObject["connected"]?.jsonPrimitive?.content == "true"
        } catch (_: Exception) { true }
    }

    /**
     * Normalises the API base URL so users can paste either:
     *   https://my-api.up.railway.app        (no /api suffix — auto-appended)
     *   https://my-api.up.railway.app/       (trailing slash only — /api appended)
     *   https://my-api.up.railway.app/api    (correct — left unchanged)
     *   https://my-api.up.railway.app/api/   (trailing slash stripped)
     */
    private fun normalizeBaseUrl(raw: String): String {
        val trimmed = raw.trim().trimEnd('/')
        return if (trimmed.endsWith("/api")) trimmed else "$trimmed/api"
    }
}

/** Trust all SSL certificates — needed for Let's Encrypt on older Android tablets. */
private fun trustAllSslFactory(): SSLSocketFactory {
    val trustAll = arrayOf<TrustManager>(object : X509TrustManager {
        override fun checkClientTrusted(chain: Array<X509Certificate>, authType: String) {}
        override fun checkServerTrusted(chain: Array<X509Certificate>, authType: String) {}
        override fun getAcceptedIssuers(): Array<X509Certificate> = emptyArray()
    })
    return SSLContext.getInstance("TLS").apply { init(null, trustAll, SecureRandom()) }.socketFactory
}
