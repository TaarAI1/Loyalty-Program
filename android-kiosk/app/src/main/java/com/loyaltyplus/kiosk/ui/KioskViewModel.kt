package com.loyaltyplus.kiosk.ui

import android.app.Application
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import com.loyaltyplus.kiosk.data.AnswerDto
import com.loyaltyplus.kiosk.data.CustomerDto
import com.loyaltyplus.kiosk.data.DeviceDto
import com.loyaltyplus.kiosk.data.KioskApi
import com.loyaltyplus.kiosk.data.KioskPreferences
import com.loyaltyplus.kiosk.data.SampleForm
import com.loyaltyplus.kiosk.data.SurveyForm
import com.loyaltyplus.kiosk.data.toSurveyForm
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

enum class Screen { SPLASH, SETUP, SCAN_QR, HOME, SETTINGS_PANEL, CUSTOMER_LOOKUP, FORM, THANKS }

data class KioskUiState(
    val screen: Screen = Screen.SETUP,
    val apiUrl: String = "",
    val pairingCode: String = "",
    val device: DeviceDto? = null,
    val form: SurveyForm = SampleForm.form,
    // Customer lookup
    val customerName: String = "",
    val customerPhone: String = "",
    val customer: CustomerDto? = null,
    val isLookingUp: Boolean = false,
    val lookupToast: ToastMessage? = null,
    // Form
    val questionIndex: Int = 0,
    val answers: Map<Int, String> = emptyMap(),
    val showPinDialog: Boolean = false,
    val pinError: String? = null,
    val formError: String? = null,
    val isConnecting: Boolean = false,
    val connectionToast: ToastMessage? = null,
    val isSubmitting: Boolean = false,
    val submitToast: ToastMessage? = null,
    val sidebarOpen: Boolean = false,
    val isAutoConnecting: Boolean = false,
)

data class ToastMessage(
    val message: String,
    val isError: Boolean = false,
)

class KioskViewModel(application: Application) : AndroidViewModel(application) {

    private val prefs = KioskPreferences(application)

    private val _state = MutableStateFlow(
        KioskUiState(
            screen = Screen.SPLASH,
            apiUrl = prefs.apiUrl,
            pairingCode = prefs.pairingCode,
        ),
    )
    val state: StateFlow<KioskUiState> = _state.asStateFlow()

    private var pollingJob: Job? = null

    fun finishSplash() {
        if (prefs.setupComplete) {
            _state.update { it.copy(screen = Screen.HOME, isAutoConnecting = true) }
            autoConnect()
        } else {
            _state.update { it.copy(screen = Screen.SCAN_QR) }
        }
    }

    private fun autoConnect() {
        viewModelScope.launch {
            try {
                val response = KioskApi.connect(prefs.apiUrl, prefs.pairingCode)
                _state.update {
                    it.copy(
                        isAutoConnecting = false,
                        device = response.device,
                        form = response.form.toSurveyForm(),
                        connectionToast = null,
                    )
                }
            } catch (e: Exception) {
                val isGone = e.message?.contains("not found", ignoreCase = true) == true ||
                             e.message?.contains("404") == true ||
                             e.message?.contains("no form assigned", ignoreCase = true) == true
                if (isGone) {
                    // Device or assignment was removed — reset and ask to re-pair
                    prefs.setupComplete = false
                    _state.update {
                        it.copy(
                            isAutoConnecting = false,
                            screen = Screen.SCAN_QR,
                            connectionToast = ToastMessage(
                                "Device was removed. Please scan the QR code to reconnect.",
                                isError = true,
                            ),
                        )
                    }
                } else {
                    _state.update {
                        it.copy(
                            isAutoConnecting = false,
                            connectionToast = ToastMessage(
                                "Could not load form data. Tap the gear icon to reconnect.",
                                isError = true,
                            ),
                        )
                    }
                }
            } finally {
                startPolling()
            }
        }
    }

    private fun startPolling() {
        pollingJob?.cancel()
        pollingJob = viewModelScope.launch {
            var statusCheckCounter = 0
            while (true) {
                delay(5_000L)
                val s = _state.value
                // Only poll when sitting on the Home screen and not busy
                if (s.screen != Screen.HOME) continue

                // ── Status check every 30 s (every 6th cycle) ─────────────────
                statusCheckCounter++
                if (statusCheckCounter % 6 == 0) {
                    val connected = KioskApi.checkStatus(prefs.apiUrl, prefs.pairingCode)
                    if (!connected) {
                        prefs.setupComplete = false
                        _state.update {
                            it.copy(
                                screen = Screen.SCAN_QR,
                                connectionToast = ToastMessage(
                                    "Device was removed. Please scan the QR code to reconnect.",
                                    isError = true,
                                ),
                            )
                        }
                        break // stop this polling loop; a new one starts on next connect()
                    }

                    // ── Form refresh — pick up form changes from the web dashboard ──
                    try {
                        val refreshed = KioskApi.connect(prefs.apiUrl, prefs.pairingCode)
                        val current = _state.value.form
                        if (refreshed.form.id != current.id || refreshed.form.name != current.name) {
                            _state.update { it.copy(form = refreshed.form.toSurveyForm()) }
                        }
                    } catch (_: Exception) { /* silent — don't crash on form refresh failure */ }
                }

                // ── Pending-survey poll ────────────────────────────────────────
                try {
                    val pending = KioskApi.pollPendingSurvey(prefs.apiUrl, prefs.pairingCode)
                    if (pending != null) {
                        _state.update {
                            it.copy(
                                screen = Screen.CUSTOMER_LOOKUP,
                                customerName = pending.customerName ?: "",
                                customerPhone = pending.customerPhone ?: "",
                                customer = null,
                                lookupToast = null,
                            )
                        }
                    }
                } catch (_: Exception) { /* silent — polling should never crash the app */ }
            }
        }
    }

    fun stopPolling() {
        pollingJob?.cancel()
        pollingJob = null
    }

    // ── Settings fields ───────────────────────────────────────────────────────

    fun onApiUrlChange(value: String) = _state.update { it.copy(apiUrl = value, connectionToast = null) }
    fun onPairingCodeChange(value: String) = _state.update { it.copy(pairingCode = value, connectionToast = null) }

    // ── Connect ───────────────────────────────────────────────────────────────

    fun connect() {
        val s = _state.value
        if (s.apiUrl.isBlank() || s.pairingCode.isBlank()) {
            _state.update { it.copy(connectionToast = ToastMessage("Enter API URL and pairing code.", isError = true)) }
            return
        }
        viewModelScope.launch {
            _state.update { it.copy(isConnecting = true, connectionToast = null) }
            try {
                val response = KioskApi.connect(s.apiUrl, s.pairingCode)
                prefs.apiUrl = s.apiUrl
                prefs.pairingCode = s.pairingCode
                prefs.setupComplete = true
                _state.update {
                    it.copy(
                        isConnecting = false,
                        device = response.device,
                        form = response.form.toSurveyForm(),
                        screen = Screen.HOME,
                        sidebarOpen = false,
                        connectionToast = ToastMessage("Connected to ${response.device.name}!", isError = false),
                    )
                }
                startPolling()
            } catch (e: Exception) {
                val message = when {
                    e.message?.contains("404") == true -> "Device not found. Check your pairing code."
                    e.message?.contains("UnknownHost") == true ||
                    e.message?.contains("ConnectException") == true -> "Cannot reach server. Check the API URL."
                    else -> e.message?.take(120) ?: "Connection failed."
                }
                _state.update { it.copy(isConnecting = false, connectionToast = ToastMessage(message, isError = true)) }
            }
        }
    }

    fun clearToast() = _state.update { it.copy(connectionToast = null) }

    // ── QR scan helpers ───────────────────────────────────────────────────────

    /** Called when the QR scanner successfully reads a code. Expected JSON: {"url":"…","code":"…"} */
    fun onQrScanned(rawValue: String) {
        try {
            val json = org.json.JSONObject(rawValue)
            val url  = json.optString("url").trim()
            val code = json.optString("code").trim().uppercase()
            if (url.isBlank() || code.isBlank()) {
                _state.update { it.copy(connectionToast = ToastMessage("QR code is invalid. Try manual entry.", isError = true)) }
                return
            }
            _state.update { it.copy(apiUrl = url, pairingCode = code, screen = Screen.SETUP) }
            // Auto-connect immediately
            connect()
        } catch (_: Exception) {
            _state.update { it.copy(connectionToast = ToastMessage("Could not read QR code. Try manual entry.", isError = true)) }
        }
    }

    /** Switch from Scan QR screen to manual Setup screen */
    fun navigateToManualSetup() = _state.update {
        it.copy(screen = if (prefs.setupComplete) Screen.SETTINGS_PANEL else Screen.SETUP)
    }

    fun navigateToScanQr() = _state.update {
        it.copy(screen = Screen.SCAN_QR, connectionToast = null)
    }

    // ── Sidebar navigation ────────────────────────────────────────────────────

    fun toggleSidebar() = _state.update { it.copy(sidebarOpen = !it.sidebarOpen) }
    fun closeSidebar() = _state.update { it.copy(sidebarOpen = false) }

    fun navigateHome() = _state.update {
        it.copy(screen = Screen.HOME, sidebarOpen = false)
    }

    fun navigateSettingsPanel() = _state.update {
        it.copy(screen = Screen.SETTINGS_PANEL, sidebarOpen = false, connectionToast = null)
    }

    // ── Customer lookup ───────────────────────────────────────────────────────

    fun onCustomerNameChange(value: String) = _state.update { it.copy(customerName = value, lookupToast = null) }
    fun onCustomerPhoneChange(value: String) = _state.update { it.copy(customerPhone = value, lookupToast = null) }
    fun clearLookupToast() = _state.update { it.copy(lookupToast = null) }

    fun navigateCustomerLookup() = _state.update {
        it.copy(
            screen = Screen.CUSTOMER_LOOKUP,
            customerName = "",
            customerPhone = "",
            customer = null,
            lookupToast = null,
            sidebarOpen = false,
        )
    }

    fun lookupCustomer() {
        val s = _state.value
        val phone = s.customerPhone.trim()
        if (phone.isBlank()) {
            _state.update { it.copy(lookupToast = ToastMessage("Please enter a phone number.", isError = true)) }
            return
        }
        viewModelScope.launch {
            _state.update { it.copy(isLookingUp = true, lookupToast = null) }
            try {
                val customer = KioskApi.lookupCustomer(prefs.apiUrl, phone, prefs.pairingCode)
                _state.update {
                    it.copy(
                        isLookingUp = false,
                        customer = customer,
                        customerName = customer.name,
                        screen = Screen.FORM,
                        questionIndex = 0,
                        answers = emptyMap(),
                        formError = null,
                    )
                }
            } catch (e: Exception) {
                val message = when {
                    e.message?.contains("not found") == true ||
                    e.message?.contains("404") == true -> "Customer does not exist in LoyaltyPlus."
                    else -> e.message?.take(120) ?: "Lookup failed."
                }
                _state.update { it.copy(isLookingUp = false, lookupToast = ToastMessage(message, isError = true)) }
            }
        }
    }

    // ── Form navigation ───────────────────────────────────────────────────────

    /** Called when Fill Form is tapped — goes to customer lookup first */
    fun startForm() = navigateCustomerLookup()

    fun setAnswer(questionId: Int, value: String) {
        _state.update { it.copy(answers = it.answers + (questionId to value), formError = null) }
    }

    fun nextQuestion() {
        val s = _state.value
        val question = s.form.questions.getOrNull(s.questionIndex) ?: return
        if (question.required && s.answers[question.id].isNullOrBlank()) {
            _state.update { it.copy(formError = "Please choose an answer to continue.") }
            return
        }
        if (s.questionIndex >= s.form.questions.lastIndex) {
            submitForm()
            return
        }
        _state.update { it.copy(questionIndex = s.questionIndex + 1, formError = null) }
    }

    fun previousQuestion() {
        _state.update { it.copy(questionIndex = (it.questionIndex - 1).coerceAtLeast(0), formError = null) }
    }

    private fun submitForm() {
        val s = _state.value
        viewModelScope.launch {
            _state.update { it.copy(isSubmitting = true) }
            try {
                val answers = s.answers.map { (qId, value) ->
                    AnswerDto(questionId = qId, value = value)
                }
                KioskApi.submit(
                    apiUrl = prefs.apiUrl,
                    pairingCode = prefs.pairingCode,
                    answers = answers,
                    customerName = s.customerName.ifBlank { null },
                    customerPhone = s.customerPhone.ifBlank { null },
                )
                _state.update { it.copy(isSubmitting = false, screen = Screen.THANKS) }
            } catch (e: Exception) {
                // Still navigate to THANKS so the customer isn't stuck,
                // but record the error so it can be shown on screen.
                _state.update {
                    it.copy(
                        isSubmitting = false,
                        screen = Screen.THANKS,
                        submitToast = ToastMessage("Save failed: ${e.message}", isError = true),
                    )
                }
            }
        }
    }

    fun clearSubmitToast() = _state.update { it.copy(submitToast = null) }

    fun resetForNextCustomer() = _state.update {
        it.copy(
            screen = Screen.HOME,
            questionIndex = 0,
            answers = emptyMap(),
            formError = null,
            submitToast = null,
            customer = null,
            customerName = "",
            customerPhone = "",
        )
    }

    // ── Legacy PIN ────────────────────────────────────────────────────────────

    fun requestSettings() = _state.update { it.copy(showPinDialog = true, pinError = null) }
    fun dismissPin() = _state.update { it.copy(showPinDialog = false, pinError = null) }

    fun submitPin(pin: String) {
        if (pin == prefs.staffPin) {
            _state.update {
                it.copy(
                    screen = Screen.SETTINGS_PANEL,
                    showPinDialog = false,
                    pinError = null,
                    apiUrl = prefs.apiUrl,
                    pairingCode = prefs.pairingCode,
                    connectionToast = null,
                )
            }
        } else {
            _state.update { it.copy(pinError = "Wrong PIN. Default is ${KioskPreferences.DEFAULT_PIN}.") }
        }
    }
}
