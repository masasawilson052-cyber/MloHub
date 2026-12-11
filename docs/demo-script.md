# MloHub 5-Minute Investor & Partner Demo Script

> **Setup (3 Screens Side by Side)**
> - **Screen 1 (Left)**: Customer Android Phone (Chrome / Installed MloHub PWA) signed in as `customer@demo.mlohub.tz` (or demo customer from `docs/demo-accounts.local.md`)
> - **Screen 2 (Center)**: Restaurant Wall Tablet (1,280×800 landscape Chrome — installed MloHub PWA, **Start shift** tapped, **Turn on alerts** active) signed in as `owner@demo.mlohub.tz`
> - **Screen 3 (Right)**: Admin Laptop (Chrome) signed in as `admin1@demo.mlohub.tz` (Maker, TOTP ready) + incognito window signed in as `admin2@demo.mlohub.tz` (Checker, TOTP ready)
>
> **Pre-demo checklist (T-10 minutes)**: Run `npx tsx scripts/demo-preflight.ts` and confirm **`VERDICT: GO`**.
> **Fallback rule**: Keep a pre-recorded clean 5-minute MP4 screen capture of this exact script stored locally on the laptop desktop (`MloHub-Demo-Backup.mp4`). If venue Wi-Fi drops, switch immediately to the offline video — never debug live.

---

## Act 1 (0:00 – 0:55): Customer Discovers & Pays in Sinza

**On Screen 1 (Customer Phone):**
1. Open MloHub home screen (note the yellow `MAJARIBIO / DEMO` staging bar).
2. Point out the **`New near you`** row (`Mpya` badge on recently launched restaurants) and **`Kitchen verified by MloHub`** badge (backed by live GPS camera photos + walkthrough video).
3. Tap **Mama Amina Kitchen (Sinza)** (or **Kariakoo Pilau House**), add **Pilau Nyama**, open Checkout, choose Delivery/Takeaway, and tap **Pay** → tap **Staging Test Payment** (webhook path with staging signature).

- **English line**:
  > "This is MloHub on a normal Android phone — installable directly from Chrome, no Play Store friction. Customers immediately see **Mpya** for new restaurants in their first 30 days and **Verified Kitchen** badges backed by GPS-checked kitchen photos. Let's order Pilau Nyama in Sinza and pay with mobile money."
- **Swahili line**:
  > "Hii ni MloHub kwenye simu ya kawaida ya Android — inawekwa moja kwa moja kupitia Chrome. Mteja anaona alama ya **Mpya** na **Jiko Lililothibitishwa** kwa picha za GPS. Tuagize Pilau Nyama Sinza na tulipe kwa simu."

---

## Act 2 (0:55 – 1:45): Kitchen Tablet Rings, Accepts & Cooks On Time

**On Screen 2 (Restaurant Wall Tablet):**
1. The new paid order triggers the loud chime + banner (and Web Push notification if screen was locked).
2. Point to the live accept countdown (**"Accept within 09:52"** — auto-cancels & refunds if missed, auto-pauses after 2 consecutive misses).
3. Tap **Accept**, choose **15 min** prep chip, watch the card move from **Mpya (New)** → **Inapikwa (Cooking)** with green honest countdown to `estimated_ready_at`.
4. Note the **Honest Ready Guard** (disabled for the first 3 minutes on both tablet and server so kitchens cannot game ready times). On a pre-accepted order older than 3 minutes, tap **Tayari (Ready)**.

- **English line**:
  > "Within two seconds the wall tablet rings. Notice the accept countdown — if a restaurant ignores a paid order, MloHub cancels and refunds the customer automatically, and pauses a store that misses two in a row. The chef taps Accept with 15 minutes; the customer's phone immediately updates with an honest arrival time."
- **Swahili line**:
  > "Ndani ya sekunde mbili tableti ya jikoni inalia. Kuna muda wa kukubali — mgahawa usipojibu, mteja anarejeshewa pesa kiotomatiki. Mpishi anabonyeza Kubali dakika 15, na mteja anaona muda halisi wa chakula kuwa tayari."

---

## Act 3 (1:45 – 2:45): Admin Live Board, Daily Money Check & Two-Person Payouts

**On Screen 3 (Admin Laptop):**
1. Show **Live** tab: real-time counts at top, problem queue sorted by severity (zero customer phones exposed on the board; opening an order logs an audit row).
2. Click **Money Control → Daily Reconciliation**: show today's server-computed balance (`Captured vs Ledger`, `Debits = Credits`, `Refunds`, `Payables`) all **OK (TZS 0 diff)**.
3. Click **Settlements & Payouts**:
   - Admin 1 (**Maker**) approves a pending settlement (with TOTP AAL2).
   - Try clicking **Release** as Admin 1 → refused by the server (`403: a different admin must release this payout`).
   - Switch to Admin 2 (**Checker**) window → releases the payout cleanly.

- **English line**:
  > "On the operations laptop, our Live board surfaces only real exceptions — stuck payments, late kitchens, silent tablets. Every morning at 6 AM our ledger reconciles every shilling automatically. And for money safety, payouts enforce strict four-eyes control in Postgres: Admin 1 prepares and approves, but only Admin 2 can release funds."
- **Swahili line**:
  > "Kwenye kompyuta ya uongozi, ubao wa Live unaonyesha matatizo halisi pekee. Kila asubuhi mfumo unahakiki hesabu za fedha hadi shilingi ya mwisho. Malipo ya migahawa yanahitaji viongozi wawili: mmoja anakagua, mwingine anaidhinisha kutuma."

---

## Act 4 (2:45 – 3:35): Customer Missing Item & Traceable Refund

**On Screen 1 (Customer Phone) → Screen 3 (Admin Laptop) → Screen 1:**
1. On Customer Phone, open the completed order → tap **Get Help / Report issue** → choose **Missing item**.
2. On Admin Laptop, approve the refund request → advance/show the traceable refund timeline (**Requested → Approved → Sent to provider → Confirmed by provider**).
3. Show Customer Phone displaying the same plain-language refund tracker (never marked done without provider confirmation).

- **English line**:
  > "When something goes wrong, customers never chase support in the dark. Reporting a missing item opens a tracked refund with four honest milestones, and the restaurant's payout is adjusted automatically in the ledger."
- **Swahili line**:
  > "Kitu kikikosekana, mteja anaripoti ndani ya programu na kuona hatua nne za wazi za marejesho ya pesa mpaka zinapothibitishwa na mtandao."

---

## Act 5 (3:35 – 4:20): Restaurant Daily Summary, Health Score & 30-Day Growth Plan

**On Screen 2 (Restaurant Wall Tablet):**
1. Open **Dashboard**: show the **Today / Leo** card (orders, net earnings from server ledger, median accept time, on-time ready %).
2. Scroll to **Health Card**: explain the fair 28-day score (`GOOD / WATCH / AT RISK / REVIEW`, warnings first, never instant bans, holidays excluded).
3. Show **30 Days to Success** growth tasks (`60% dish photos`, `first 5 orders`, `90% accept under 3 min`, `zero missed orders`, `WhatsApp shop share`).

- **English line**:
  > "Every evening at 9 PM the owner gets a Swahili summary of their day, a fair health score that coaches before penalising, and a 30-day launch checklist with 0% commission for their first month."
- **Swahili line**:
  > "Kila jioni saa 3 usiku mmiliki anapata muhtasari wa siku, alama ya afya ya mgahawa yenye ushauri wa kuboresha, na mpango wa siku 30 bila kamisheni kwa mwezi wa kwanza."

---

## Act 6 (4:20 – 5:00): Closing Numbers Slide (Fees, Unit Economics & Pilot Plan)

Show final slide (offline PDF/slide deck on laptop):
- **Commission & Fees**:
  - First 30 days after launch: **0% commission** (`new_restaurant_free_days = 30`)
  - Ongoing commission: **8% Delivery** | **5% Takeaway** | **0% Dine-In**
  - Customer service fee: **3% capped at TZS 200–500**
- **Illustrative Unit Economics (TZS 12,000 Delivery Order)**:
  - Food subtotal: `TZS 12,000`
  - Restaurant commission (8%): `TZS 960`
  - Customer service fee (3%): `TZS 360`
  - Gross MloHub take: `TZS 1,320` (~11% blended) before Selcom collection & payout fees
- **Dar es Salaam Pilot Plan (First 60 Days)**:
  - **2 dense corridors**: Sinza / Mwenge / Ubungo (students + offices) and Mikocheni / Kinondoni / Masaki.
  - **Target**: 25 verified restaurants + mama lishe kitchens, 1,500+ completed orders, <5% avoidable cancellations, 0 unreconciled shillings.

- **English closing line**:
  > "Everything you just saw — PWA, kitchen alerts, four-eyes payouts, daily reconciliation, and Tanzania PDPA privacy controls — is running live on real Postgres and edge functions today. We are ready for our Sinza and Mikocheni pilot."
- **Swahili closing line**:
  > "Kila ulichoona leo kinafanya kazi halisi kwenye mfumo wetu. Tuko tayari kuanza majaribio ya mwanzo Sinza na Mikocheni."

---

## Offline Backup Video Recording Instructions
1. Run `npx tsx scripts/demo-reset.ts` then `npx tsx scripts/demo-preflight.ts` (confirm `GO`).
2. Arrange Customer Phone (360px Chrome DevTools or scrcpy mirror), Restaurant Tablet (1280×800), and Admin Laptop side by side in OBS Studio (`1920×1080`, 30 fps, crisp audio).
3. Record one clean uninterrupted 5-minute take with **no real personal data** on screen.
4. Save to Desktop as `MloHub-Demo-Backup.mp4` and verify playback offline (Wi-Fi disabled).
