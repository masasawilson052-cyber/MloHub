# Restaurant Portal Unmissable New-Order Alerts — Staging & Android Verification Guide

This guide walks through testing the full kitchen alert flow on **staging** (Chrome laptop + physical Android phone) without ever touching production.

---

## 1. Environment Variables to Set

### A. Local terminal (for running the automated backend test script against staging)
Set these in your PowerShell / bash session (**never** point to production `rrebkpeumvqffuwtqvje`):

```powershell
$env:SUPABASE_URL = "https://<YOUR-STAGING-PROJECT-REF>.supabase.co"
$env:SUPABASE_SERVICE_ROLE_KEY = "<YOUR-STAGING-SERVICE-ROLE-KEY>"
$env:SUPABASE_ANON_KEY = "<YOUR-STAGING-ANON-KEY>"
```

### B. Staging Supabase Edge Function Secrets (in Supabase Dashboard -> Edge Functions -> Secrets)
Ensure the staging `process-notification-outbox` function has:

- `SMS_ORDER_UPDATES_ENABLED=true`
- `SMS_TEST_ALLOWLIST=2557XXXXXXXX` (comma-separated Tanzanian phone numbers of your test owner phone)
- `SMS_PROVIDER=beem` (or `nextsms`) plus the matching provider credentials (`BEEM_API_KEY`, `BEEM_SECRET_KEY`, `BEEM_SENDER_ID` or `NEXTSMS_USERNAME`, `NEXTSMS_PASSWORD`, `NEXTSMS_SENDER_ID`)
- `APP_HOST=<your-staging-web-host>` (e.g. `staging.mlohub.app`)
- `NOTIFICATION_WORKER_SECRET=<matching vault secret NOTIFICATION_WORKER_SECRET>`

### C. Local Expo Web / Android client targeting staging
Point your local `.env.local` (or shell env) to staging before starting Expo:

```powershell
$env:EXPO_PUBLIC_APP_ENV = "staging"
$env:EXPO_PUBLIC_SUPABASE_URL = "https://<YOUR-STAGING-PROJECT-REF>.supabase.co"
$env:EXPO_PUBLIC_SUPABASE_ANON_KEY = "<YOUR-STAGING-ANON-KEY>"
```

---

## 2. Deploy Migration & Edge Function to Staging

```powershell
# 1. Push the new migration (resolve_event_recipients + get_unaccepted_paid_orders_for_sms)
supabase db push --project-ref <YOUR-STAGING-PROJECT-REF>

# 2. Deploy the updated outbox worker
supabase functions deploy process-notification-outbox --project-ref <YOUR-STAGING-PROJECT-REF>
```

---

## 3. Run the Automated Backend Verification Suite Against Staging

```powershell
npx tsx scripts/test-portal-alerts.ts
```

**What you should see:**
- `PART 1`: All spoken-amount assertions pass (`"Agizo jipya, elfu kumi na mbili"`, `"New order, twelve thousand shillings"`, multi-order counts) and both WAV assets in `assets/sounds/` verify as valid PCM WAV files.
- `PART 2`:
  - `resolve_event_recipients` for `RESTAURANT_NEW_PAID_ORDER` returns active `OWNER` and active `STAFF` with `VIEW_ORDERS`, and **excludes** any member with `is_active = false`.
  - `get_unaccepted_paid_orders_for_sms(3)` returns a paid `PENDING` order >= 3 minutes old with the owner's verified phone, ignores orders < 3 minutes old or already `ACCEPTED`, and stops returning the order once its `order_ignored_3m:<order_id>` dedupe log is recorded.

---

## 4. Chrome Laptop Verification (1,280 px & 360 px DevTools)

Start the web app pointed at staging:
```powershell
npm run web
```

1. **Start shift / Anza zamu:**
   - Sign in as a restaurant owner/manager and open `/restaurant-portal`.
   - **See:** Full-screen **"Start your kitchen shift"** / **"Anza zamu ya jikoni"** overlay with one big **"Start shift"** / **"Anza zamu"** button.
   - Click it.
   - **Hear:** Crisp 2-note test chime (`shift-test-chime.wav`).
   - **See:** **"Can you hear this?"** / **"Unasikia sauti hii?"** with **"Yes, I heard it"** and **"Test sound again"**. Click **"Yes, I heard it"**.
   - **See:** **"End shift"** / **"Maliza zamu"** pill appears in the top header. Reloading the page the same day remembers the shift (and displays a one-tap bar to re-enable audio if the browser suspended `AudioContext`).

2. **New paid order alert:**
   - From another browser/incognito window (customer account), place and pay a TZS 12,000 order for this branch.
   - **Hear (every 10 seconds):** Loud 3-note ascending chime (`new-order-chime.wav`), followed by the voice line (`"New order, twelve thousand shillings"` in EN or `"Agizo jipya, elfu kumi na mbili"` in SW — **amount only**, never customer name/phone; chime-only if no voice is installed for the active language).
   - **See:**
     - Browser tab title flashes `(1) NEW ORDER` / `(1) AGIZO JIPYA`.
     - Full-width orange alert banner appears on **every** portal tab (switch between Overview, Kitchen, Menu, Settings to confirm it stays pinned).
   - Click **"Mute 2 minutes"** / **"Nyamazisha dak 2"**: sound/voice pauses with a live `02:00` countdown (no permanent mute option); banner stays visible; chime resumes automatically after 2 minutes if still unaccepted.
   - Click **"Open order"** / **"Fungua agizo"** (or accept/reject the order): repeating chime, voice, banner, and tab flash stop immediately.

3. **Offline & reconnect safety:**
   - In Chrome DevTools -> Network -> switch throttling to **Offline** (or turn Wi-Fi off).
   - **See:** Full-width red bar: **"Offline: you may miss orders"** / **"Hakuna mtandao: unaweza kukosa maagizo"**.
   - While offline, place and pay a new order from another device.
   - Turn Wi-Fi / Network back **Online**.
   - **See & hear:** Red bar disappears, portal automatically resyncs orders, and the missed paid order immediately triggers the banner, tab flash, chime, and voice.

4. **End shift:**
   - Click **"End shift"** / **"Maliza zamu"** in the header.
   - **See:** Wake lock released, active alerts cleared, and the Start shift overlay returns.

---

## 5. Physical Android Phone Verification

Build and install the development/preview APK (with `expo-keep-awake`, `expo-speech`, `expo-audio` compiled in):
```powershell
npx expo run:android
# or build with EAS for staging preview
```

1. **Login vs Start shift push permission:**
   - Sign in as a restaurant staff account with `VIEW_ORDERS` permission.
   - **Verify:** No push-permission pop-up appears at login.
   - Open `/restaurant-portal`, tap **Start shift** -> hear `shift-test-chime.wav` -> tap **Yes, I heard it**.
   - **See:** Push permission prompt appears right after Start shift. Grant permission and verify a row is saved in `public.push_tokens` for this user.
   - **Verify screen awake:** Leave phone untouched past its normal screen-timeout (e.g., 30s/1min); screen stays awake via `expo-keep-awake`.

2. **Foreground new-order alert:**
   - Place and pay a TZS 12,000 order from a customer account.
   - **Hear & feel:** Repeating chime every 10s (`expo-audio`), phone vibration pattern, and spoken amount (`expo-speech`, amount only — or chime-only if no matching language voice is installed).
   - **Verify stop:** Tap **Open order** or **Accept & Set Prep Time** -> chime, vibration, and voice stop.

3. **Background push notification (channel `orders`):**
   - Put the app in the background / lock the phone screen.
   - Place and pay a new order.
   - **Hear & see:** High-priority Android push notification arrives on channel **`orders`** with sound (`New paid order` / `Oda mpya iliyolipwa`).
   - Tap the notification -> opens `/restaurant-portal?order=...` directly on the Orders tab.
   - Confirm an inactive member (`restaurant_members.is_active = false`) does **not** receive the push.

4. **3-minute ignored-order SMS fallback:**
   - Ensure the restaurant owner's profile has a verified phone (`is_phone_verified = true`) listed in staging `SMS_TEST_ALLOWLIST`.
   - Place and pay a TZS 12,000 order and **do not accept it** for 3 minutes.
   - Wait for the per-minute `process-notification-outbox` cron (or trigger it manually with `x-worker-secret`).
   - **Receive:** Exactly **one** SMS on the owner's phone:
     `MloHub: Agizo jipya #MLO-XXXX TZS 12,500 linasubiri. Kubali ndani ya dakika 5: https://<APP_HOST>/restaurant-portal?order=MLO-XXXX`
   - Wait another 2 minutes: confirm **no duplicate SMS** is sent (`sms_logs.dedupe_key = 'order_ignored_3m:<order_id>'`).
