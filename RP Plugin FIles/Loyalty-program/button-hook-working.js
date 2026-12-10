var onDocUpdate = [
  "ModelEvent",
  "ModelService",
  "$http",
  "$uibModal",
  "$timeout",
  "Toast",
  "$q",
  "ModelService2",
  "ConfigurationService",
  "$state",
  function (
    ModelEvent,
    ModelService,
    $http,
    $uibModal,
    $timeout,
    Toast,
    $q,
    ModelService2,
    ConfigurationService,
    $state,
  ) {
    // LoyaltyPro API Configuration — resolved from ConfigurationService on first auth
    var LOYALTY_API_URL = "";
    var authToken = null;
    var authPromise = null;
    // In-memory so it survives repeated onBeforeSave calls
    var personaShownKey = null;
    var personaModalOpen = false;
    var customerLPId = "";

    // function showPersonaOnce(document, customer) {
    //   var key = (document.sid || document.id || 'new') + ':' + customer.sid;
    //   if (personaModalOpen || personaShownKey === key) { return; }
    //   personaShownKey = key;
    //   // showCustomerpersonaModal(customer.sid);   // promise NOT returned, so the save isn't blocked
    // }
    function reloadPage() {
      $state.go($state.current, {}, { reload: true });
    }
    console.log(
      "Available country codes from config:",
      window.appConfig.countries,
    );

    // Function to extract country code and clean mobile number using config
    function extractCountryCodeAndMobile(mobileNumber) {
      if (!mobileNumber) {
        return { countryCode: "92", mobile: "" };
      }

      var cleaned = mobileNumber.toString().replace(/[\s\-\(\)\+]/g, "");

      var countryCodesList = [];
      if (window.appConfig.countries && window.appConfig.countries.length > 0) {
        countryCodesList = window.appConfig.countries.slice();
      }

      countryCodesList.sort(function (a, b) {
        return b.length - a.length;
      });

      console.log("Country codes loaded from config:", countryCodesList);

      var countryCode = "92";
      var mobile = cleaned;

      for (var i = 0; i < countryCodesList.length; i++) {
        var code = countryCodesList[i];
        if (cleaned.startsWith(code)) {
          countryCode = code;
          mobile = cleaned.substring(code.length);
          break;
        }
      }

      while (mobile.startsWith("0")) {
        mobile = mobile.substring(1);
      }

      if (!mobile || mobile.length === 0) {
        mobile = cleaned;
      }

      console.log("Mobile extraction:", {
        original: mobileNumber,
        cleaned: cleaned,
        countryCode: countryCode,
        mobile: mobile,
      });

      return { countryCode: countryCode, mobile: mobile };
    }

    // Function to authenticate with LoyaltyPro
    function authenticateLoyaltyPro() {
      if (authToken) {
        return $q.resolve(authToken);
      }

      if (authPromise) {
        return authPromise;
      }

      console.log("Authenticating with LoyaltyPro...");

      authPromise = ConfigurationService.load()
        .then(function (config) {
          LOYALTY_API_URL = (config && config.baseUrl) || "";
          return $http.post(LOYALTY_API_URL + "/api/auth/login", {
            username: "admin",
            password: "admin123",
          });
        })
        .then(function (response) {
          authToken = response.data.access_token;
          authPromise = null;
          console.log("LoyaltyPro authentication successful");
          return authToken;
        })
        .catch(function (error) {
          authPromise = null;
          console.error("LoyaltyPro authentication failed:", error);
          Toast.error("Failed to authenticate with LoyaltyPro");
          return $q.reject(error);
        });

      return authPromise;
    }

    // Function to upsert customer to LoyaltyPro
    function upsertCustomerToLoyaltyPro(customer) {
      return authenticateLoyaltyPro().then(function (token) {
        var mobileInfo = extractCountryCodeAndMobile(customer.primary_phone_no);
        var countryCode = mobileInfo.countryCode;
        var mobileNumber = mobileInfo.mobile;

        console.log(customer);
        var customerData = {
          customer_id: customer.sid || customer.id,
          name:
            customer.full_name ||
            customer.first_name + " " + customer.last_name,
          mobile: mobileNumber,
          email: customer.email_address || "",
          dob: customer.udf1_date || customer.udf1_date || "",
          gender: customer.gender || "",
          region: customer.region || customer.territory || "",
          store: customer.store_name,
          country_code: countryCode,
        };

        console.log("Extracted mobile info:", {
          original: customer.primary_phone_no,
          countryCode: countryCode,
          mobile: mobileNumber,
        });
        console.log("Upserting customer to LoyaltyPro:", customerData);

        return $http({
          method: "POST",
          url: LOYALTY_API_URL + "/api/webhooks/customer",
          headers: {
            "Content-Type": "application/json",
            Authorization: "Bearer " + token,
          },
          data: customerData,
        })
          .then(function (response) {
            console.log("Customer upserted successfully:", response.data);
            customerLPId = response.data.customer.id;
            // $scope.newCustomerID = response.data.customer.id;
            // console.log($scope)
            return response.data;
          })
          .catch(function (error) {
            console.error("Failed to upsert customer:", error);
            // Toast.error("Failed to sync customer with LoyaltyPro");
            return $q.reject(error);
          });
      });
    }

    // Document before save handler - pure $q chains, no async/await
    var handlerBefore = function ($q, document) {
      console.log("Document bt_cuid:", document.bt_cuid);

      if (document._previous_bt_cuid === undefined) {
        document._previous_bt_cuid = document.bt_cuid;
      }

      if (document._previous_bt_cuid !== document.bt_cuid) {
        console.log("Customer changed or removed, clearing loyalty flag");
        document.udf_string1 = "";
        document._previous_bt_cuid = document.bt_cuid;
      }

      if (!document.bt_cuid) {
        personaShownKey = null;
        if (document.udf_string1 === "prompt_shown") {
          console.log("No customer in document, clearing loyalty flag");
          document.udf_string1 = "";
        }
        return $q.resolve();
      }

      return getCustData(document.bt_cuid)
        .then(function (customer) {
          if (!customer) {
            console.log("No customer data found");
            return $q.resolve();
          }

          console.log("Customer data:", customer);

          if (customer.udffield01 === "enrolled") {
            console.log("Customer already enrolled, skipping modal");
            // showPersonaOnce(document, customer);   // ← replaces the commented line
            return $q.resolve();
          }

          if (document.udf_string1 === "prompt_shown") {
            console.log("Loyalty prompt already shown for this document");
            return $q.resolve();
          }

          return showEnrollmentModal(customer)
            .then(function (enrolled) {
              console.log("Enrollment result:", enrolled);

              if (enrolled === true) {
                Toast.Success(
                  "Enrollment",
                  "Enrolling customer and syncing with LoyaltyPro...",
                );
                customer.udffield01 = "enrolled";

                return upsertCustomerToLoyaltyPro(customer)
                  .then(function () {
                    // LoyaltyPro sync succeeded → now save customer
                    console.log(customerLPId);
                    customer.udffield01 = "enrolled";
                    customer.udffield02 = customerLPId;
                    return customer
                      .save()
                      .then(function () {
                        Toast.Success(
                          "Enrollment",
                          "Customer enrolled and synced with LoyaltyPro",
                        );
                        document.udf_string1 = "prompt_shown";

                        setTimeout(function () {
                          reloadPage();
                        }, 2000);
                      })
                      .catch(function (saveError) {
                        console.error(
                          "Customer save failed after loyalty sync:",
                          saveError,
                        );
                        Toast.Error(
                          "Error",
                          "Synced with LoyaltyPro but failed to save customer record",
                        );
                        document.udf_string1 = "prompt_shown";
                      });
                  })
                  .catch(function (loyaltyError) {
                    // LoyaltyPro failed → do NOT save customer, do NOT set enrolled
                    console.error(
                      "LoyaltyPro sync failed, customer NOT saved:",
                      loyaltyError,
                    );
                    Toast.Error(
                      "Error",
                      "Failed to sync with LoyaltyPro — enrollment cancelled",
                    );
                    document.udf_string1 = "prompt_shown";
                    return $q.resolve(); // don't block document save
                  });
              } else {
                console.log("User cancelled enrollment");
                document.udf_string1 = "prompt_shown";
                return $q.resolve();
              }
            })
            .catch(function (dismissError) {
              console.log("Modal dismissed or error:", dismissError);
              document.udf_string1 = "prompt_shown";
              return $q.resolve();
            });
        })
        .catch(function (error) {
          console.error("Error in enrollment process:", error);
          Toast.Error("Error", "Failed to process enrollment");
          return $q.resolve();
        });
    };

    // Customer before save handler - pure $q chains, no async/await
    var customerBeforeSaveHandler = function ($q, customer) {
      console.log("Customer before save:", customer);

      if (customer._loyaltyCheckDone) {
        console.log(
          "Loyalty check already done for this customer save operation",
        );
        return $q.resolve();
      }

      if (customer.udffield01 === "enrolled") {
        console.log("Customer already enrolled, skipping modal");
        return $q.resolve();
      }

      // return showEnrollmentModal(customer).then(function (enrolled) {
      // console.log("Enrollment result:", enrolled);

      // if (enrolled === true) {
      Toast.Success(
        "Enrollment",
        "Enrolling customer and syncing with LoyaltyPro...",
      );
      customer.primary_phone_no =
        customer.custphone.find((p) => p.primaryflag === true)?.phoneno ?? null;
      customer.email_address =
        customer.custemail?.find((p) => p.primaryflag === true)?.email ?? null;
      return upsertCustomerToLoyaltyPro(customer)
        .then(function () {
          // LoyaltyPro sync succeeded → now mark enrolled
          console.log(customer);
          customer.udffield01 = "enrolled";
          Toast.Success(
            "Enrollment",
            "Customer enrolled and synced with LoyaltyPro",
          );
          // customer.save() will proceed naturally as this is inside onBeforeSave
        })
        .catch(function (loyaltyError) {
          // LoyaltyPro failed → do NOT mark enrolled
          console.error(
            "LoyaltyPro sync failed, enrollment cancelled:",
            loyaltyError,
          );
          Toast.Error(
            "Error",
            "Failed to sync with LoyaltyPro — enrollment cancelled",
          );
          // udffield01 stays unchanged — not marked as enrolled
          return $q.resolve();
        });

      // } else {
      //   console.log("User cancelled enrollment, customer will be saved without enrollment");
      //   customer._loyaltyCheckDone = true;
      //   return $q.resolve();
      // }

      // }).catch(function (dismissError) {
      //   console.log("Modal dismissed or error:", dismissError);
      //   customer._loyaltyCheckDone = true;
      //   return $q.resolve();
      // });
    };

    // Get customer data by SID
    function getCustData(sid) {
      return ModelService.get("Customer", { sid: sid })
        .then(function (customers) {
          return customers && customers[0] ? customers[0] : null;
        })
        .catch(function (error) {
          console.error("Error in getCustData:", error);
          return $q.reject(error);
        });
    }

    // Show enrollment modal
    function showEnrollmentModal(customer) {
      var modalInstance = $uibModal.open({
        backdrop: "static",
        keyboard: false,
        windowClass: "half",
        templateUrl: "plugins/Loyalty-program/enroll-loyalty-dialog.htm",
        controller: function ($scope, $uibModalInstance) {
          $scope.customer = customer;

          $scope.enroll = function () {
            console.log("Enroll button clicked");
            // hit OTP funciton
            $uibModalInstance.close(true);
          };

          $scope.cancel = function () {
            console.log("Cancel button clicked");
            $uibModalInstance.close(false);
          };
        },
      });

      return modalInstance.result;
    }
    //    function showCustomerpersonaModal(customerSid) {
    //   personaModalOpen = true;
    //   var modalInstance = $uibModal.open({
    //     backdrop: 'static',
    //     keyboard: false,
    //     windowClass: 'half',
    //     templateUrl: 'plugins/Loyalty-program/customer-persona-page/customer-persona-dialog.htm',
    //     controller: 'CustomerPersonaController',
    //     resolve: { customerId: function () { return String(customerSid); } }
    //   });

    //   modalInstance.result.catch(function () {}).finally(function () { personaModalOpen = false; });
    //   return modalInstance.result;
    // }

    // Register event listeners
    var documentListener = ModelEvent.addListener(
      "document",
      ["onBeforeSave"],
      handlerBefore,
    );

    var customerListener = ModelEvent.addListener(
      "customer",
      ["onBeforeSave"],
      customerBeforeSaveHandler,
    );
  },
];

ConfigurationManager.addHandler(onDocUpdate);

// Send Transaction to Loyalty

ButtonHooksManager.addHandler(
  ["before_navPosTenderUpdateOnly"],
  async function (
    PrismUtilities,
    $http,
    ModelService,
    ModelEvent,
    DocumentPersistedData,
    $q,
    NotificationService,
    $state,
    prismSessionInfo,
    Toast,
    $uibModal,
    LoadingScreen,
    ConfigurationService,
  ) {
    var customerName = "";
    var customerPhone = "";

    var session = prismSessionInfo.get();
    var serverAdderess = session.serveraddress;
    var taxConfType = session.preferences.taxes_general_tax_method;

    var deferred = $q.defer();
    var LOYALTY_API_URL = "";
    var KIOSK_DEVICE_CODE = "";

    try {
      var loyaltyConfig = await ConfigurationService.load();
      LOYALTY_API_URL = (loyaltyConfig && loyaltyConfig.baseUrl) || "";
      KIOSK_DEVICE_CODE =
        (loyaltyConfig && loyaltyConfig.kioskDeviceCode) || "";
    } catch (configError) {
      deferred.reject(configError);
      return deferred.promise;
    }

    // ── Step 1: Authenticate ─────────────────────────────────────
    async function authenticateLoyaltyPro() {
      try {
        var response = await $http({
          method: "POST",
          url: LOYALTY_API_URL + "/api/auth/login",
          headers: { "Content-Type": "application/json" },
          data: { username: "admin", password: "admin123" },
        });
        return response.data.access_token;
      } catch (error) {
        console.error("Auth failed:", error);
        Toast.Error("Loyalty", "Authentication failed — transaction blocked");
        throw error;
      }
    }

    // ── Step 2: Get DCS Code ─────────────────────────────────────
    async function getDCSCode(DCS) {
      if (!DCS) return null;

      var url =
        serverAdderess +
        "/api/backoffice/dcs?filter=(dcscode,eq," +
        DCS +
        ")AND(active,eq,true)";

      try {
        var response = await $http.get(url);
        var data =
          response.data && response.data.data
            ? response.data.data
            : response.data;
        return data && data[0] ? data[0] : null;
      } catch (error) {
        console.error("Error in getDCSCode:", error);
        return null;
      }
    }

    // ── Step 2b: Build Items Array ───────────────────────────────
    async function buildItemsArray(docItems) {
      var items = [];

      for (var i = 0; i < docItems.length; i++) {
        var item = docItems[i];
        var itemSaleValue = 0;
        var totalAmount = 0;

        var DCSData = await getDCSCode(item.dcs_code);
        var DCSCode = DCSData ? DCSData.dcscode : "";
        console.log(DCSData);
        var DCS = [
          {
            dname: DCSData?.dname ?? "",
            cname: DCSData?.cname ?? "",
            sname: DCSData?.sname ?? "",
            dscname: DCSData?.dcscode ?? "",
          },
        ];

        // X

        if (taxConfType == 0) {
          itemSaleValue = item.price * item.quantity;
          totalAmount = (item.price + item.tax_amount) * item.quantity;
        } else if (taxConfType == 1) {
          itemSaleValue = (item.price - item.tax_amount) * item.quantity;
          totalAmount = item.price * item.quantity;
        }

        items.push({
          sku: item.scan_upc || "",
          description: item.item_description1 || "",
          qty: item.quantity || 0,
          unit_price: item.price || 0,
          total_price: totalAmount || 0,
          tax_amount: item.tax_amount,
          dcs: DCS,
          Item_discount: item.discount_amt,
        });
      }

      return items;
    }

    // ── Step 3: Post Earn Transaction ────────────────────────────
    async function postEarnTransaction(token, payload) {
      try {
        var response = await $http({
          method: "POST",
          url: LOYALTY_API_URL + "/api/webhooks/transaction",
          headers: {
            "Content-Type": "application/json",
            Authorization: "Bearer " + token,
          },
          data: payload,
        });
        return response.data;
      } catch (error) {
        console.error("Earn transaction failed:", error);
        Toast.Error(
          "Loyalty",
          "Failed to post earn transaction — transaction blocked",
        );
        throw error;
      }
    }

    async function sendInvoiceMail(doc, LoyaltyPlusData) {
      try {
        // Customer email check karo
        var customerEmail = doc.bt_email || doc.customer_email || "";

        if (customerEmail && customerEmail.trim() !== "") {
          // Invoice items ko email payload format mein convert karo
          var emailItems = (doc.items || []).map(function (item) {
            var qty = item.quantity || 1;
            var price = item.active_price || item.price || 0;
            var discount = item.discount || item.line_discount_amt || 0;

            return {
              name:
                item.item_description1 ||
                item.item_description2 ||
                item.name ||
                "Item",
              variant: item.item_description4 || item.item_size || "",
              sku: item.item_number || item.sku || item.upc || "",
              price: parseFloat(price) || 0,
              quantity: parseInt(qty, 10) || 1,
              discount: parseFloat(discount) || 0,
              amount:
                parseFloat(price) * parseInt(qty, 10) -
                (parseFloat(discount) || 0),
            };
          });

          // Order date format karo: "24 Sep 2026, 3:42 PM"
          var orderDate = formatOrderDate(
            doc.created_datetime || new Date().toISOString(),
          );

          // Feedback URL banao
          var feedbackUrl = `https://loyaltyplus.taar.uk/survey?retailpro_id=${doc.bt_cuid}&transaction_id=${doc.sid}`;

          // Gross total calculate karo (items ke amount ka sum)
          var grossTotal = emailItems.reduce(function (sum, it) {
            return sum + it.amount;
          }, 0);

          // Tax aur other amounts
          var taxAmount = parseFloat(doc.transaction_total_tax_amt) || 0;
          var totalAmount = parseFloat(doc.transaction_total_amt) || grossTotal;
          var amountExcludingTax = totalAmount - taxAmount;

          // Sales Tax Percent calculate karo
          var salesTaxPercent = 0;
          if (amountExcludingTax > 0 && taxAmount > 0) {
            salesTaxPercent = parseFloat(
              ((taxAmount / amountExcludingTax) * 100).toFixed(2),
            );
          }

          // ── Loyalty calculations ─────────────────────────────
          var loyaltyGrossAmount =
            parseFloat(LoyaltyPlusData.gross_amount) || 0;
          var loyaltyPointsEarned =
            parseFloat(LoyaltyPlusData.points_earned) || 0;
          var loyaltyPointsRedeemed =
            parseInt(LoyaltyPlusData.points_redeemed, 10) || 0;
          var loyaltyPointsBalance =
            (LoyaltyPlusData.points && LoyaltyPlusData.points.available) || 0;

          // Earn percent = (points_earned / gross_amount) * 100
          var loyaltyEarnPercent =
            loyaltyGrossAmount > 0
              ? parseFloat(
                  ((loyaltyPointsEarned / loyaltyGrossAmount) * 100).toFixed(2),
                )
              : 0;

          // Total discount
          var totalDiscount = parseFloat(doc.discount_amount) || 0;

          // ── Email Payload ────────────────────────────────────
          var emailPayload = {
            storeName: doc.store_name || "Uniworth",
            customerName:
              (
                (doc.bt_first_name || "") +
                " " +
                (doc.bt_last_name || "")
              ).trim() || "Customer",
            customerEmail: customerEmail.trim(),
            invoiceNumber: doc.document_no || doc.receipt_no || doc.sid || "",
            orderDate: orderDate,
            currency: doc.currency_name || "PKR",
            items: emailItems,
            grossTotal: parseFloat(grossTotal.toFixed(2)),
            amountExcludingTax: parseFloat(amountExcludingTax.toFixed(2)),
            salesTaxPercent: salesTaxPercent,
            taxAmount: parseFloat(taxAmount.toFixed(2)),
            fbrPosFee: 1,
            totalAmount: parseFloat(totalAmount.toFixed(2)),
            feedbackUrl: feedbackUrl,
            copyrightYear: new Date().getFullYear(),

            // ── Loyalty fields ─────────────────────────────────
            loyaltyEarnPercent: loyaltyEarnPercent,
            loyaltyPointsEarned: loyaltyPointsEarned,
            loyaltyPointsRedeemed: loyaltyPointsRedeemed,
            loyaltyPointsBalance: loyaltyPointsBalance,

            // ── Discount ───────────────────────────────────────
            totalDiscount: totalDiscount,
          };

          console.log("Sending invoice email with payload:", emailPayload);

          // Email API call karo
          var emailResponse = await $.ajax({
            url: "http://localhost:3000/api/invoices/send", // ← relative URL, same origin, HTTPS
            type: "POST",
            contentType: "application/json",
            headers: {
              "x-api-key": "971419da10ff8345e05dccc0a0c70487220b2483ae78e7c4",
            },
            data: JSON.stringify(emailPayload),
            dataType: "json",
          });

          console.log("Invoice email sent successfully:", emailResponse);
          Toast.Success("Email", "Invoice email sent to customer successfully");
        } else {
          console.warn("Customer email not available, skipping invoice email");
        }
      } catch (emailError) {
        // Email fail ho jaye to loyalty flow ko block mat karo
        console.error("Invoice email sending failed:", emailError);
        Toast.Error("Email", "Invoice email could not be sent");
      }
    }
    function formatOrderDate(isoString) {
      try {
        var date = new Date(isoString);

        var months = [
          "Jan",
          "Feb",
          "Mar",
          "Apr",
          "May",
          "Jun",
          "Jul",
          "Aug",
          "Sep",
          "Oct",
          "Nov",
          "Dec",
        ];

        var day = date.getDate();
        var month = months[date.getMonth()];
        var year = date.getFullYear();

        var hours = date.getHours();
        var minutes = date.getMinutes();
        var ampm = hours >= 12 ? "PM" : "AM";

        hours = hours % 12;
        hours = hours ? hours : 12;
        minutes = minutes < 10 ? "0" + minutes : minutes;

        return (
          day +
          " " +
          month +
          " " +
          year +
          ", " +
          hours +
          ":" +
          minutes +
          " " +
          ampm
        );
      } catch (e) {
        return new Date().toLocaleString();
      }
    }

    // ── Step 4: Show Feedback Dialog ─────────────────────────────
    function showFeedbackDialog() {
      var modalInstance = $uibModal.open({
        backdrop: "static",
        keyboard: false,
        windowClass: "half",
        templateUrl: "plugins/Loyalty-program/feedback-dialog.htm",
        controller: [
          "$scope",
          "$uibModalInstance",
          "$http",
          function ($scope, $uibModalInstance, $http) {
            $scope.customerName = customerName;
            $scope.customerPhone = customerPhone;
            $scope.sending = false;
            $scope.statusMsg = "";
            $scope.statusType = "";

            $scope.sendToKiosk = function () {
              $scope.sending = true;
              $scope.statusMsg = "";
              $http({
                method: "POST",
                url: LOYALTY_API_URL + "/api/forms/kiosk/push-survey",
                headers: { "Content-Type": "application/json" },
                data: {
                  deviceCode: KIOSK_DEVICE_CODE,
                  customerName: $scope.customerName,
                  customerPhone: $scope.customerPhone,
                },
              })
                .then(function () {
                  $scope.sending = false;
                  $scope.statusMsg = "Customer sent to kiosk successfully!";
                  $scope.statusType = "success";
                  setTimeout(function () {
                    $uibModalInstance.close();
                  }, 1500);
                })
                .catch(function () {
                  $scope.sending = false;
                  $scope.statusMsg = "Failed to send. Please try again.";
                  $scope.statusType = "error";
                });
            };

            $scope.skip = function () {
              $uibModalInstance.close();
            };
          },
        ],
      });

      return modalInstance.result.catch(function () {
        return;
      });
    }

    // ── Main Flow ────────────────────────────────────────────────
    try {
      var data = await ModelService.get("Document", {
        cols: "item.*,*",
        sid: DocumentPersistedData.DocumentInformation.Sid,
      });

      if (!data || !data[0]) {
        console.error("No document data found");
        Toast.Error("Loyalty", "Document not found — transaction blocked");
        deferred.reject("Document not found");
        return deferred.promise;
      }

      var doc = data[0];
      console.log("DOC", doc);

      customerName = (
        (doc.bt_first_name || "") +
        " " +
        (doc.bt_last_name || "")
      ).trim();
      customerPhone = doc.bt_primary_phone_no || "";

      if (!doc.bt_cuid || doc.bt_udf1 !== "enrolled") {
        console.error("Customer not found or not enrolled");
        deferred.resolve();
        return deferred.promise;
      }

      var items = await buildItemsArray(doc.items || []);

      var earnPayload = {
        transaction_id: doc.sid || "",
        cust_sid: doc.bt_cuid || "",
        customer_mobile: doc.bt_primary_phone_no || "",
        customer_name: (
          (doc.bt_first_name || "") +
          " " +
          (doc.bt_last_name || "")
        ).trim(),
        sale_amount:
          doc.transaction_total_amt - doc.transaction_total_tax_amt || 0,
        tax_amount: doc.transaction_total_tax_amt || 0,
        gross_amount: doc.transaction_total_amt || 0,
        redeem_points: parseInt(doc.udf_string4, 10) || 0,
        transaction_date: doc.created_datetime || new Date().toISOString(),
        store: doc.store_name || session.store_name || "RetailPro",
        region: doc.region || session.region || "RetailPro",
        receipt_no: doc.document_no || doc.receipt_no || "",
        outlet: doc.workstation_name || session.workstation_name || "RetailPro",
        country_code: "92",
        items: items,
        total_discount: doc.total_discount_amt,
      };
      LoadingScreen.Enable = true;

      var token = await authenticateLoyaltyPro();
      var response = await postEarnTransaction(token, earnPayload);
      console.log(response);
      // X
      var emailResponse = await sendInvoiceMail(doc, response);
      LoadingScreen.cancel();
      var msg =
        response && response.message
          ? response.message
          : "Loyalty points earned successfully";
      Toast.Success("Loyalty Points", msg);

      if (KIOSK_DEVICE_CODE) {
        await showFeedbackDialog();
      }

      deferred.resolve();
    } catch (error) {
      console.error("Loyalty flow failed:", error);
      var msg =
        error.data && error.data.message
          ? error.data.message
          : "Failed to process loyalty points";
      Toast.Error("Loyalty", msg);
      deferred.reject(error);
    }

    return deferred.promise;
  },
);

// Redeem Window

ButtonHooksManager.addHandler(
  ["before_posTransactionTenderTransaction"],
  function (
    PrismUtilities,
    $http,
    ModelService,
    ModelEvent,
    DocumentPersistedData,
    $q,
    NotificationService,
    $state,
    $uibModal,
    Toast,
    ConfigurationService,
  ) {
    var deferred = $q.defer();
    var LOYALTY_API_URL = "";

    // ── Step 1: Authenticate ─────────────────────────────────────
    function authenticateLoyaltyPro() {
      return ConfigurationService.load()
        .then(function (config) {
          LOYALTY_API_URL = (config && config.baseUrl) || "";
          return $http({
            method: "POST",
            url: LOYALTY_API_URL + "/api/auth/login",
            headers: { "Content-Type": "application/json" },
            data: {
              username: "admin",
              password: "admin123",
            },
          });
        })
        .then(function (response) {
          console.log("Auth successful");
          return response.data.access_token;
        })
        .catch(function (error) {
          console.error("Auth failed:", error);
          Toast.Error("Loyalty", "Authentication failed — transaction blocked");
          return $q.reject(error);
        });
    }

    // ── Step 2: Check Customer Points ────────────────────────────
    function checkCustomerPoints(token, phone) {
      return $http({
        method: "GET",
        url: LOYALTY_API_URL + "/api/customers?search=" + phone,
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer " + token,
        },
      })
        .then(function (response) {
          console.log("Customer points fetched:", response.data);
          return response.data;
        })
        .catch(function (error) {
          console.error("Failed to fetch customer points:", error);
          Toast.Error(
            "Loyalty",
            "Failed to fetch customer points — transaction blocked",
          );
          return $q.reject(error);
        });
    }

    // ── Step 3: Extract Country Code & Mobile ────────────────────
    function extractCountryCodeAndMobile(mobileNumber) {
      if (!mobileNumber) {
        return { countryCode: "92", mobile: "" };
      }

      var cleaned = mobileNumber.toString().replace(/[\s\-\(\)\+]/g, "");

      var countryCodesList = [];
      if (window.appConfig.countries && window.appConfig.countries.length > 0) {
        countryCodesList = window.appConfig.countries.slice();
      }

      countryCodesList.sort(function (a, b) {
        return b.length - a.length;
      });

      console.log("Country codes loaded from config:", countryCodesList);

      var countryCode = "92";
      var mobile = cleaned;

      for (var i = 0; i < countryCodesList.length; i++) {
        var code = countryCodesList[i];
        if (cleaned.startsWith(code)) {
          countryCode = code;
          mobile = cleaned.substring(code.length);
          break;
        }
      }

      while (mobile.startsWith("0")) {
        mobile = mobile.substring(1);
      }

      if (!mobile || mobile.length === 0) {
        mobile = cleaned;
      }

      console.log("Mobile extraction:", {
        original: mobileNumber,
        cleaned: cleaned,
        countryCode: countryCode,
        mobile: mobile,
      });

      return { countryCode: countryCode, mobile: mobile };
    }

    // ── Step 4: Open Redeem Modal ─────────────────────────────────
    function openRedeemModal(customerInfo, doc) {
      var modalOptions = {
        backdrop: "static",
        keyboard: false,
        windowClass: "app-modal-window",
        templateUrl: "plugins/Loyalty-program/loyalty-redeem-dialog.htm",
        controller: [
          "$scope",
          "$uibModalInstance",
          "Toast",
          function ($scope, $uibModalInstance, Toast) {
            // ── Populate scope ────────────────────────────
            $scope.customer = customerInfo;
            $scope.totalPoints = customerInfo.totalPoints || 0;
            $scope.pointsToRedeem = 0;
            $scope.total_discount_amount = 0;
            $scope.points_remained = customerInfo.totalPoints || 0;
            $scope.document = doc;

            var burnRate =
              customerInfo.tier && customerInfo.tier.redeemValue
                ? parseFloat(customerInfo.tier.redeemValue)
                : 0;

            console.log("Modal opened — customer:", customerInfo);
            console.log("Total points available:", $scope.totalPoints);

            // ── calcPoints ────────────────────────────────
            // ── calcPoints ────────────────────────────────
            $scope.calcPoints = function () {
              // Parse to integer to avoid "010" string concat issue
              $scope.pointsToRedeem = parseInt($scope.pointsToRedeem, 10) || 0;

              // Clamp: cannot exceed available points
              if ($scope.pointsToRedeem > $scope.totalPoints) {
                $scope.pointsToRedeem = $scope.totalPoints;
                Toast.Error(
                  "Loyalty",
                  "Cannot redeem more than available points: " +
                    $scope.totalPoints,
                );
              }

              // Clamp: cannot go below zero
              if ($scope.pointsToRedeem < 0 || !$scope.pointsToRedeem) {
                $scope.pointsToRedeem = 0;
              }

              // Burn rate from tier

              // Discount = points * burn rate
              $scope.total_discount_amount = $scope.pointsToRedeem * burnRate;

              // Remaining points after redemption
              $scope.points_remained =
                $scope.totalPoints - $scope.pointsToRedeem;

              console.log(
                "Calc — redeemed:",
                $scope.pointsToRedeem,
                "| discount:",
                $scope.total_discount_amount,
                "| remaining:",
                $scope.points_remained,
              );
            };

            // ── maxPts ────────────────────────────────────
            $scope.maxPts = function () {
              console.log("hello");
              var docTotal = doc.transaction_total_amt || 0;
              console.log(burnRate);
              var maxByDocTotal =
                burnRate > 0 ? Math.floor(docTotal / burnRate) : 0;
              console.log(maxByDocTotal);

              // Use whichever is lower — available points or doc total coverage
              $scope.pointsToRedeem = Math.min(
                $scope.totalPoints,
                maxByDocTotal,
              );
              // $scope.pointsToRedeem = $scope.totalPoints;
              $scope.calcPoints();
              console.log(
                "Max points set:",
                $scope.pointsToRedeem,
                "| Doc total:",
                docTotal,
                "| Max by doc:",
                maxByDocTotal,
              );
            };

            // ── resetPoints ───────────────────────────────
            $scope.resetPoints = function () {
              $scope.pointsToRedeem = 0;
              $scope.total_discount_amount = 0;
              $scope.points_remained = $scope.totalPoints;
              console.log("Points reset to defaults");
            };

            // ── applyPoints ───────────────────────────────
            $scope.applyPoints = async function () {
              if (!$scope.pointsToRedeem || $scope.pointsToRedeem <= 0) {
                Toast.Error(
                  "Loyalty",
                  "Please enter a valid points amount to redeem",
                );
                return;
              }

              if ($scope.pointsToRedeem > $scope.totalPoints) {
                Toast.Error(
                  "Loyalty",
                  "Cannot redeem more than available points: " +
                    $scope.totalPoints,
                );
                return;
              }

              if (
                !$scope.document.items ||
                $scope.document.items.length === 0
              ) {
                Toast.Error(
                  "Loyalty",
                  "Cannot apply points — no items on document",
                );
                return;
              }
              var burnRate =
                customerInfo.tier && customerInfo.tier.redeemValue
                  ? parseFloat(customerInfo.tier.redeemValue)
                  : 0;

              // apply discout on document

              doc.manual_disc_reason = "Loyalty Discount";
              doc.manual_disc_type = 2;
              doc.manual_disc_value = Math.round($scope.total_discount_amount);
              doc.udf_string4 = $scope.pointsToRedeem;

              await doc.save().then(async function () {
                var result = {
                  applied: true,
                  pointsToRedeem: $scope.pointsToRedeem,
                  totalDiscountAmount: $scope.total_discount_amount,
                  pointsRemaining: $scope.points_remained,
                  burnRate: burnRate,
                };

                console.log("Applying points:", result);
                $uibModalInstance.close(result);
              });
            };

            // ── close ─────────────────────────────────────
            $scope.close = function () {
              console.log("Modal closed without redeeming");
              $uibModalInstance.close({ applied: false });
            };
          },
        ],
      };

      return $uibModal.open(modalOptions).result;
    }

    // ── Main Flow ────────────────────────────────────────────────

    // Guard: validate document info
    if (
      !DocumentPersistedData ||
      !DocumentPersistedData.DocumentInformation ||
      !DocumentPersistedData.DocumentInformation.Sid
    ) {
      Toast.Error(
        "Loyalty",
        "Document information is missing — transaction blocked",
      );
      deferred.reject("Missing document information");
      return deferred.promise;
    }

    ModelService.get("Document", {
      cols: "*",
      sid: DocumentPersistedData.DocumentInformation.Sid,
    })
      .then(function (data) {
        if (!data || !data[0]) {
          Toast.Error("Loyalty", "Document not found — transaction blocked");
          deferred.reject("Document not found");
          return;
        }

        var doc = data[0];
        console.log("Document loaded:", doc);

        // No customer — skip loyalty silently
        if (!doc.bt_cuid) {
          console.log("No customer on transaction, skipping loyalty redeem");
          deferred.resolve();
          return;
        }

        //Loyalty Discount Already Applied.
        if (doc.udf_string4 && parseInt(doc.udf_string4, 10) >= 1) {
          console.log("Discount Already Applied, skipping loyalty Modal");
          deferred.resolve();
          return;
        }

        //Item Should be their for Loyalty Discount.
        if (doc.items.length == 0) {
          console.log("Discount Already Applied, skipping loyalty Modal");
          deferred.resolve();
          return;
        }
        //  console.log(customerInfo)

        // Ask user if they want to redeem points
        NotificationService.addConfirm(
          "DO YOU WANT TO USE LOYALTY POINTS ?",
          "LOYALTY",
        )
          .then(function (userConfirmed) {
            console.log("User confirmed:", userConfirmed);

            // User said No — proceed normally
            if (!userConfirmed) {
              console.log("User declined loyalty points");
              sessionStorage.setItem("redeemPoints", 0);
              deferred.resolve();
              return;
            }

            // User said Yes → Auth → Check points → Open modal
            authenticateLoyaltyPro()
              .then(function (token) {
                var mobileInfo = extractCountryCodeAndMobile(
                  doc.bt_primary_phone_no,
                );
                console.log("Mobile info:", mobileInfo);

                return checkCustomerPoints(token, mobileInfo.mobile);
              })
              .then(function (customerData) {
                // No customer found in loyalty
                if (!customerData.data || customerData.data.length === 0) {
                  Toast.Error(
                    "Loyalty",
                    "Customer not found in loyalty system",
                  );
                  deferred.reject("Customer not found in loyalty");
                  return;
                }
                console.log(customerData.data);
                console.log("doc_id", doc.bt_cuid);
                var customerInfo = "";
                //////// Fetching the accurate customer info ///////////
                customerData.data.forEach((cust, index) => {
                  if (cust.retailproId === doc.bt_cuid) {
                    customerInfo = cust;
                  }
                });
                ////////////////////////////////////////////////////////
                console.log("902 -Customer info:", customerInfo);

                // var customerInfo = customerData.data[0];
                //var customerInfo = customerData.data[0];
                console.log("Customer info:", customerInfo);

                // Customer inactive or no points
                if (!customerInfo.isActive) {
                  Toast.Error(
                    "Loyalty",
                    "Customer loyalty account is inactive",
                  );
                  deferred.reject("Customer loyalty account inactive");
                  return;
                }

                if (
                  !customerInfo.totalPoints ||
                  customerInfo.totalPoints <= 0
                ) {
                  Toast.Error(
                    "Loyalty",
                    "Customer has no loyalty points to redeem",
                  );
                  deferred.resolve(); // no points = not an error, just proceed
                  return;
                }

                // Open redeem modal
                console.log(customerInfo);
                return openRedeemModal(customerInfo, doc);
              })
              .then(function (modalResult) {
                if (!modalResult) {
                  deferred.resolve();
                  return;
                }

                if (modalResult.applied) {
                  console.log("Points redeemed:", modalResult.pointsToRedeem);
                  sessionStorage.setItem(
                    "redeemPoints",
                    modalResult.pointsToRedeem,
                  );
                  Toast.Success(
                    "Loyalty",
                    "Loyalty points applied successfully",
                  );
                } else {
                  console.log("Modal closed without redeeming");
                  sessionStorage.setItem("redeemPoints", 0);
                }

                deferred.resolve();
              })
              .catch(function (error) {
                console.error("Loyalty redeem flow failed:", error);
                var msg =
                  error && error.data && error.data.message
                    ? error.data.message
                    : "Loyalty redeem failed — transaction blocked";
                Toast.Error("Loyalty", msg);
                deferred.reject(error);
              });
          })
          .catch(function (error) {
            console.error("Confirmation dialog failed:", error);
            Toast.Error("Loyalty", "Failed to show confirmation dialog");
            deferred.reject(error);
          });
      })
      .catch(function (error) {
        console.error("Failed to fetch document:", error);
        Toast.Error("Loyalty", "Failed to load document — transaction blocked");
        deferred.reject(error);
      });

    return deferred.promise;
  },
);

// on remove customer check if discount then remove all the disocunt

ButtonHooksManager.addHandler(
  ["before_posTransactionRemoveCustomer"],
  function (
    PrismUtilities,
    $http,
    ModelService,
    ModelEvent,
    DocumentPersistedData,
    $q,
    NotificationService,
    $state,
    Toast,
    $timeout,
  ) {
    var docScope = angular
      .element(document.getElementById("tenderbutton"))
      .scope();
    var deferred = $q.defer();

    // ── Guard ─────────────────────────────────────────────────────
    if (
      !DocumentPersistedData ||
      !DocumentPersistedData.DocumentInformation ||
      !DocumentPersistedData.DocumentInformation.Sid
    ) {
      Toast.Error("Loyalty", "Document information is missing");
      deferred.reject("Missing document information");
      return deferred.promise;
    }

    var BASE_URL = "http://logo-test:8080/v1";

    // ── Step 1: UnSpread Document Discount (RPC) ──────────────────
    function unspreadDocumentDiscount(docSid) {
      return $http({
        method: "POST",
        url: BASE_URL + "/rpc",
        headers: { "Content-Type": "application/json" },
        data: [
          {
            Params: { unspreadfrom: 0, sid: docSid },
            MethodName: "UnSpreadDocumentDiscount",
          },
        ],
      })
        .then(function (response) {
          console.log("UnSpread successful:", response.data);
          return response.data;
        })
        .catch(function (error) {
          console.error("UnSpread failed:", error);
          Toast.Error("Loyalty", "Failed to unspread document discount");
          return $q.reject(error);
        });
    }

    // ── Step 2: Delete Loyalty Discount (REST) ────────────────────
    function deleteLoyaltyDiscount(docSid, discountSid) {
      return $http({
        method: "DELETE",
        url: BASE_URL + "/rest/document/" + docSid + "/discount/" + discountSid,
        headers: { "Content-Type": "application/json" },
      })
        .then(function (response) {
          console.log("Loyalty discount deleted:", response.data);
          return response.data;
        })
        .catch(function (error) {
          console.error("Delete discount failed:", error);
          Toast.Error("Loyalty", "Failed to delete loyalty discount");
          return $q.reject(error);
        });
    }

    // ── Step 3: Clear udf_string4 on document ─────────────────────
    function clearLoyaltyFlag(docSid) {
      return ModelService.get("Document", {
        cols: "sid,row_version,udf_string4,udf_string1",
        sid: docSid,
      })
        .then(function (freshData) {
          if (!freshData || !freshData[0]) {
            Toast.Error(
              "Loyalty",
              "Failed to fetch fresh document for flag clear",
            );
            return $q.reject("Fresh document not found");
          }

          var freshDoc = freshData[0];
          freshDoc.udf_string4 = null;
          freshDoc.udf_string1 = null;

          return freshDoc
            .save()
            .then(function () {
              console.log("udf_string4 cleared successfully on fresh document");
            })
            .catch(function (error) {
              console.error("Failed to clear udf_string4:", error);
              Toast.Error(
                "Loyalty",
                "Failed to clear loyalty flag on document",
              );
              return $q.reject(error);
            });
        })
        .catch(function (error) {
          console.error("Failed to fetch fresh document:", error);
          Toast.Error("Loyalty", "Failed to fetch document for flag clear");
          return $q.reject(error);
        });
    }

    // ── Main Flow ─────────────────────────────────────────────────
    ModelService.get("Document", {
      cols: "*,discount.*",
      sid: DocumentPersistedData.DocumentInformation.Sid,
    })
      .then(function (data) {
        if (!data || !data[0]) {
          Toast.Error("Loyalty", "Document not found");
          deferred.reject("Document not found");
          return;
        }

        var doc = data[0];
        console.log("Document loaded:", doc);

        // No loyalty discount applied — skip silently
        if (!doc.udf_string4 || parseInt(doc.udf_string4, 10) < 1) {
          console.log("No loyalty discount applied, skipping removal");
          deferred.resolve();
          return;
        }

        // Find loyalty discount SID from discounts array
        var loyaltyDiscount = null;
        if (doc.discounts && doc.discounts.length > 0) {
          for (var i = 0; i < doc.discounts.length; i++) {
            if (
              doc.discounts[i].disc_reason &&
              doc.discounts[i].disc_reason === "Loyalty Discount"
            ) {
              loyaltyDiscount = doc.discounts[i];
              break;
            }
          }
        }

        if (!loyaltyDiscount || !loyaltyDiscount.sid) {
          console.warn("Loyalty discount not found in discounts array");
          Toast.Error(
            "Loyalty",
            "Loyalty discount record not found on document",
          );
          deferred.reject("Loyalty discount not found");
          return;
        }

        console.log("Loyalty discount found:", loyaltyDiscount);

        var docSid = doc.sid;
        var discountSid = loyaltyDiscount.sid;

        // Step 1 → UnSpread
        unspreadDocumentDiscount(docSid)
          .then(function () {
            // Step 2 → Delete loyalty discount
            return deleteLoyaltyDiscount(docSid, discountSid);
          })
          .then(function () {
            // Step 3 → Clear udf_string4
            return clearLoyaltyFlag(docSid);
          })
          .then(function () {
            Toast.Success("Loyalty", "Loyalty discount removed successfully");
            docScope.$parent.refreshTransactionDetails();
          })
          .then(function () {
            $timeout(function () {
              deferred.resolve();
            }, 1000);
          })
          .catch(function (error) {
            console.error("Loyalty discount removal failed:", error);
            var msg =
              error && error.data && error.data.message
                ? error.data.message
                : "Failed to remove loyalty discount";
            Toast.Error("Loyalty", msg);
            deferred.reject(error);
          });
      })
      .catch(function (error) {
        console.error("Failed to fetch document:", error);
        Toast.Error("Loyalty", "Failed to load document");
        deferred.reject(error);
      });

    return deferred.promise;
  },
);

