# External Email API (for integrators)

## Endpoint

```
POST https://loyaltyplus-api.taar.uk/api/configuration/send-email
```

**Auth (required):** `x-api-key: <API_KEY>`  
(or `Authorization: Bearer <API_KEY>`)

No JWT login needed.

## Request body

| Field | Required | Description |
|---|---|---|
| `to` | yes | Recipient email |
| `subject` | yes | Subject line |
| `html` | one of html/body | Full HTML email |
| `body` | one of html/body | Plain text (API wraps it) |
| `from` | no | Defaults to SMTP From in Loyalty Plus config |
| `fromName` | no | Defaults to config From Name |
| `type` | no | Label in notification logs (e.g. `transaction`) |
| `customerId` | no | Customer UUID to link the log |
| `sync` | no | `true` = send now via SMTP; default = queue |

## Feedback / survey URL

Put this in the email HTML button / link:

```
https://loyaltyplus.taar.uk/survey?retailpro_id=<RETAILPRO_CUSTOMER_ID>&transaction_id=<TRANSACTION_OR_RECEIPT_ID>
```

Example:

```
https://loyaltyplus.taar.uk/survey?retailpro_id=745052947000102257&transaction_id=INV-10042
```

## HTML template

Use `docs/external-email-template.html`. Replace placeholders:

- `{{customer_name}}`
- `{{receipt_no}}`
- `{{amount}}`
- `{{points_earned}}`
- `{{points_redeemed}}`
- `{{total_points}}`
- `{{tier}}`
- `{{feedback_url}}` ← the survey URL above

Then paste the filled HTML into the `html` field of the API request.

## Postman

Import `LoyaltyPlus-External-Email.postman_collection.json`.

1. Set collection variable `apiKey` to the production `API_KEY`.
2. Fill `toEmail`, `retailproId`, `transactionId`, and the other data variables.
3. Run **1. Send email (queued — recommended)**.

## Example curl

```bash
curl -X POST "https://loyaltyplus-api.taar.uk/api/configuration/send-email" \
  -H "Content-Type: application/json" \
  -H "x-api-key: YOUR_API_KEY" \
  -d '{
    "to": "customer@example.com",
    "subject": "You earned 125 points — Loyalty Plus",
    "from": "noreply@taar.co.uk",
    "fromName": "Loyalty Plus",
    "type": "transaction",
    "html": "<p>Hi Akmal,</p><p><a href=\"https://loyaltyplus.taar.uk/survey?retailpro_id=CUST1&transaction_id=TX1\">Share feedback</a></p>"
  }'
```

Success (queued):

```json
{ "success": true, "mode": "queued", "jobId": "...", "logId": "...", "to": "...", "from": "...", "subject": "..." }
```
