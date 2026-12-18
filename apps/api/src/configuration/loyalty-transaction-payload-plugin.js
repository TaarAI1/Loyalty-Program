// ============================================================
// PATCH: Retail Pro button-hook.js — Loyalty Plus sale / return payload
// Paste into the same place you currently build `earnPayload`.
// POST to: LOYALTY_API_URL + '/api/webhooks/transaction'
// ============================================================

/**
 * Build Loyalty Plus webhook payload for a sale OR a return.
 *
 * Fixes vs old payload:
 * - transaction_type + original_transaction_id only when returning
 * - amounts always positive (Math.abs) so returns reverse points correctly
 * - sale_amount uses parentheses (avoid operator surprises)
 * - original_transaction_id omitted on normal sales
 *
 * @param {object} doc     - Prism document
 * @param {object} session - current session
 * @param {array}  items   - from buildItemsArray(doc.items) (returned lines only on returns)
 */
function buildLoyaltyTransactionPayload(doc, session, items) {
  var isReturn =
    (Number(doc.return_subtotal) || 0) > 0 ||
    !!doc.ref_sale_sid ||
    (doc.transaction_type && String(doc.transaction_type).toLowerCase() === 'return');

  var paidGross = Math.abs(Number(doc.transaction_total_amt) || 0);
  var tax = Math.abs(Number(doc.transaction_total_tax_amt) || 0);
  var redeemPts = isReturn ? 0 : (parseInt(doc.udf_string4, 10) || 0);

  // Prefer item totals when present (partial return = only returned lines)
  var itemsNet = 0;
  var itemsGross = 0;
  if (items && items.length) {
    for (var i = 0; i < items.length; i++) {
      var it = items[i] || {};
      itemsNet += Math.abs(Number(it.net_amount != null ? it.net_amount : it.total_price) || 0);
      itemsGross += Math.abs(Number(it.gross_amount != null ? it.gross_amount : it.total_price) || 0);
    }
  }

  var gross = paidGross;
  var net = Math.abs(gross - tax);
  if (isReturn && itemsNet > 0) {
    net = itemsNet;
    gross = itemsGross > 0 ? itemsGross : itemsNet + tax;
  } else {
    // After full points redeem, POS due can be 0 — recover merchandise total
    if (gross <= 0 && itemsGross > 0) gross = itemsGross;
    if (gross <= 0 && itemsNet > 0) gross = itemsNet + tax;
    if (gross <= 0 && redeemPts > 0) gross = paidGross + redeemPts;
    if (redeemPts > 0) gross = Math.max(gross, paidGross + redeemPts, itemsGross);
    net = Math.abs(gross - tax);
    if (net <= 0 && gross > 0) net = gross;
  }

  var payload = {
    // ALWAYS unique id of THIS document (return doc sid ≠ original sale sid)
    transaction_id: String(doc.sid || doc.document_no || ''),
    transaction_type: isReturn ? 'return' : 'sale',
    cust_sid: String(doc.bt_cuid || ''),
    customer_mobile: doc.bt_primary_phone_no || '',
    customer_name: ((doc.bt_first_name || '') + ' ' + (doc.bt_last_name || '')).trim(),
    sale_amount: net,
    tax_amount: tax,
    gross_amount: gross,
    // On returns Loyalty Plus restores redeem from the original sale — send 0
    redeem_points: redeemPts,
    transaction_date: doc.created_datetime || new Date().toISOString(),
    store: doc.store_name || (session && session.store_name) || 'RetailPro',
    region: doc.region || (session && session.region) || 'RetailPro',
    receipt_no: doc.document_no || doc.receipt_no || '',
    outlet: doc.workstation_name || (session && session.workstation_name) || 'RetailPro',
    country_code: '92',
    items: items || [],
    total_discount: Math.abs(Number(doc.total_discount_amt) || 0),
  };

  // Only attach original sale link on returns
  if (isReturn && doc.ref_sale_sid) {
    payload.original_transaction_id = String(doc.ref_sale_sid);
  }

  return payload;
}

// ── Usage (replace your old earnPayload block) ───────────────────────────────
//
// var items = buildItemsArray(doc.items || []);
// var earnPayload = buildLoyaltyTransactionPayload(doc, session, items);
//
// authenticateLoyaltyPro().then(function (token) {
//   return postEarnTransaction(token, earnPayload); // same POST /api/webhooks/transaction
// })...
//
// ============================================================
