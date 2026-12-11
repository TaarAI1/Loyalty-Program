
prismApp.controller('EnrollController', [
    '$scope',
    '$uibModalInstance',
    '$http',
    '$location',
    '$interval',
    '$q',
    'from',
    'ConfigurationService',
    'Toast',

    function (
        $scope,
        $uibModalInstance,
        $http,
        $location,
        $interval,
        $q,
        from,
        ConfigurationService,
        Toast
    ) {

        console.log("from:", from);

        // ---------------------------------
        // Customer Information
        // ---------------------------------

        var dialog = document.getElementById("bt_customer");
        var scope = angular.element(dialog).scope();

        console.log(scope);

        var custPhones = scope.$parent.$parent.customerService.active.custphone;
        var primaryPhone = null;
        var country_name = null;

        if (Array.isArray(custPhones)) {
            var primaryObj = custPhones.find(function (p) {
                return p.primaryflag === true;
            });

            if (primaryObj) {
                primaryPhone = primaryObj.phoneno;
            }
        }

        console.log("Primary Phone:", primaryPhone);

        // Primary email (used as OTP fallback when the customer has no WhatsApp)
        var activeCustomer = scope.$parent.$parent.customerService.active || {};
        var primaryEmail = null;
        var custEmails = activeCustomer.custemail;
        if (Array.isArray(custEmails)) {
            var primaryEmailObj = custEmails.find(function (e) {
                return e.primaryflag === true;
            }) || custEmails[0];
            if (primaryEmailObj && primaryEmailObj.email) {
                primaryEmail = String(primaryEmailObj.email).trim();
            }
        }
        var activeCustomerName = ((activeCustomer.first_name || '') + ' ' + (activeCustomer.last_name || '')).trim();

        console.log("Primary Email:", primaryEmail);

        // ---------------------------------
        // Document ID
        // ---------------------------------

        var path = $location.$$path;
        var match = path.match(/\/docs\/(\d+)/);

        if (match) {
            var docId = match[1];
            console.log("Doc ID:", docId);
        }

        // ---------------------------------
        // Variables
        // ---------------------------------

        var baseUrl = '';
        var authToken = null;

        var otpTimer = null;
        var countdownInterval = null;

        // ---------------------------------
        // Scope Variables
        // ---------------------------------

        $scope.otp = new Array(4).fill('');
        $scope.generatedOtp = null;
        $scope.otpExpiry = null;

        $scope.successMessage = "";
        $scope.errorMessage = "";

        $scope.countdown = 0;

        // ---------------------------------
        // Authentication
        // ---------------------------------

        function loginToBackend() {

            if (authToken) {
                return $q.when(authToken);
            }

            return $http.post(
                baseUrl + '/api/auth/login',
                {
                    username: 'admin',
                    password: 'admin123'
                },
                {
                    headers: {
                        'Content-Type': 'application/json'
                    }
                }
            ).then(function (res) {

                authToken = res.data.access_token;

                console.log("Login successful, token saved");

                return authToken;

            }).catch(function (err) {

                console.error("Login Error:", err);

                return $q.reject(err);
            });
        }

        // ---------------------------------
        // Send OTP
        // ---------------------------------

     $scope.generateOtp = function () {

    if (!authToken) {
        $scope.errorMessage = "Authentication required.";
        return $q.reject(new Error("Authentication required."));
    }

    if (!primaryPhone) {
        $scope.errorMessage = "Customer primary phone number not found.";
        return $q.reject(new Error("Primary phone not found."));
    }

    // Validate Pakistan number before sending
    var check = validatePakistanPhone(primaryPhone);
    if (!check.valid) {
        $scope.errorMessage = check.error;
        $scope.successMessage = "";
        return $q.reject(new Error(check.error));
    }

    var endpoint = from === 'Registration'
        ? 'send-otp'
        : 'send-redemption-otp';

    $scope.generatedOtp = Math.floor(1000 + Math.random() * 9000).toString();

    var otpDuration = from === 'Redemption' ? 600000 : 300000;

    $scope.otpExpiry = Date.now() + otpDuration;
    $scope.countdown = otpDuration / 1000;

    return $http.post(
        baseUrl + '/api/configuration/whatsapp/' + endpoint,
        {
            to: check.e164,               // +923431234567
            code: $scope.generatedOtp,
            customer_name: activeCustomerName || "Customer",
            email: primaryEmail || undefined
        },
        {
            headers: {
                'Content-Type': 'application/json',
                'Authorization': 'Bearer ' + authToken
            }
        }
    ).then(function (res) {

        console.log("OTP Sent Response:", res.data);

        var channels = (res.data && res.data.channels) || [];
        if (channels.indexOf('email') !== -1 && channels.indexOf('whatsapp') === -1) {
            $scope.successMessage = "WhatsApp unavailable — OTP sent to the customer's email.";
        } else {
            $scope.successMessage = "OTP sent successfully to your WhatsApp.";
        }
        $scope.errorMessage = "";

        if (countdownInterval) {
            $interval.cancel(countdownInterval);
        }

        countdownInterval = $interval(function () {
            $scope.countdown--;

            if ($scope.countdown <= 0) {
                $scope.countdown = 0;
                $interval.cancel(countdownInterval);
                countdownInterval = null;
            }
        }, 1000);

        return res.data;

    }).catch(function (err) {

        console.error("Send OTP Error:", err);

        $scope.errorMessage = "Failed to send OTP. Please try again.";
        $scope.successMessage = "";

        // OTP was never delivered, so invalidate it
        $scope.generatedOtp = null;
        $scope.otpExpiry = 0;

        return $q.reject(err);
    });
};

        // ---------------------------------
        // Initialize Configuration & Login
        // ---------------------------------

        ConfigurationService.load()

            .then(function (config) {

                baseUrl = (config && config.baseUrl || '')
                    .replace(/\/+$/, '');

                if (!baseUrl) {
                    return $q.reject(
                        new Error("Loyalty API Base URL is missing.")
                    );
                }

                console.log("Loyalty API URL:", baseUrl);

                return loginToBackend();
            })

            .then(function () {

                return $scope.generateOtp();

            })

            .catch(function (err) {

                console.error("Initialization Error:", err);

                Toast.Error('error',err)

                $scope.errorMessage =
                    "Unable to initialize OTP service.";
            });


        // ---------------------------------
        // OTP Input Navigation
        // ---------------------------------

        $scope.moveNext = function (event, index) {

            var key = event.key;

            if (key.match(/[0-9]/) && index < $scope.otp.length - 1) {
                event.target.nextElementSibling.focus();

            } else if (key === "Backspace" && index > 0) {
                event.target.previousElementSibling.focus();
            }
        };


        // ---------------------------------
        // Verify OTP
        // ---------------------------------

        $scope.verifyOtp = function () {

            var enteredOtp = $scope.otp.join('');

            $scope.errorMessage = '';
            $scope.successMessage = '';

            if (!$scope.generatedOtp || Date.now() > $scope.otpExpiry) {

                $scope.errorMessage =
                    "OTP expired. Please request a new one.";

                console.log("OTP expired");

                return;
            }

            if (enteredOtp === $scope.generatedOtp) {

                $scope.successMessage =
                    "OTP Verified Successfully!";

                console.log("OTP Match:", enteredOtp);

                $uibModalInstance.close({
                    action: 'verify',
                    verified: true
                });

            } else {

                $scope.errorMessage =
                    "Invalid OTP. Please try again.";

                console.log(
                    "OTP Invalid. Entered:",
                    enteredOtp
                );
            }
        };


        // ---------------------------------
        // Resend OTP
        // ---------------------------------

        $scope.resendOtp = function () {

            $scope.otp = new Array(4).fill('');

            $scope.errorMessage = '';
            $scope.successMessage = '';

            if (!authToken) {
                $scope.errorMessage =
                    "Authentication is not ready. Please try again.";

                return;
            }

            return $scope.generateOtp();
        };


        // ---------------------------------
        // Format Countdown
        // ---------------------------------

        $scope.formatTime = function (seconds) {

            var minutes = Math.floor(seconds / 60);
            var remainingSeconds = seconds % 60;

            return minutes + ":" +
                (remainingSeconds < 10
                    ? "0" + remainingSeconds
                    : remainingSeconds);
        };


        // ---------------------------------
        // Cleanup Timers
        // ---------------------------------

        function cleanupTimers() {

            if (otpTimer) {
                clearTimeout(otpTimer);
                otpTimer = null;
            }

            if (countdownInterval) {
                $interval.cancel(countdownInterval);
                countdownInterval = null;
            }
        }


        // ---------------------------------
        // Cancel Modal
        // ---------------------------------

        $scope.cancel = function () {

            cleanupTimers();

            $uibModalInstance.dismiss('cancel');
        };


        // Cleanup when modal closes
        $scope.$on('$destroy', function () {
            cleanupTimers();
        });

       // ---------- Phone validation helper ----------
// ---------- Pakistan phone validation ----------
function validatePakistanPhone(phone) {
    var raw = String(phone || '').trim();
    var digits = raw.replace(/\D/g, '');

    if (!digits) {
        return { valid: false, error: "Phone number is empty." };
    }

    // Normalize to the 10-digit national number (3XXXXXXXXX)
    var national;
    if (digits.indexOf('0092') === 0) {
        national = digits.substring(4);       // 00923431234567
    } else if (digits.indexOf('92') === 0 && digits.length === 12) {
        national = digits.substring(2);       // +923431234567 / 923431234567
    } else if (digits.charAt(0) === '0' && digits.length === 11) {
        national = digits.substring(1);       // 03431234567
    } else if (digits.length === 10) {
        national = digits;                    // 3431234567
    } else {
        return {
            valid: false,
            error: "Invalid Pakistan number. Use 03XX XXXXXXX or +92 3XX XXXXXXX."
        };
    }

    // Pakistani mobile numbers: 10 digits, starting with 3
    if (!/^3\d{9}$/.test(national)) {
        return {
            valid: false,
            error: "Invalid Pakistan mobile number. It must start with 03 (e.g. 0343 1234567)."
        };
    }

    return {
        valid: true,
        country: 'PK',
        dialCode: '92',
        national: national,
        e164: '+92' + national                // e.g. +923431234567
    };
}

    }
]);
