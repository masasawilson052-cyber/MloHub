# Google Play Console Answers (Content Rating, Target Audience & Release)

## 1. Target Audience & Content
- **Target age group:** **18 and over (Adults 18+)** — because both apps process real-money mobile money and cash-on-delivery transactions and restaurant merchant settlements.
- **Could your store listing unintentionally appeal to children?** No.
- **News / COVID-19 / Government apps:** No.

## 2. Content Rating Questionnaire (IARC)
- **Violence / Fear / Sexual content / Profanity:** None.
- **Controlled substances / Alcohol / Tobacco:** None (standard restaurant food & drinks).
- **Simulated gambling / Real-money gambling / Loot boxes / Chance mechanics:** **No**. Phase 7 promotions, referral vouchers, and loyalty stamp cards are deterministic rules (Spend X save Y, every Nth order), with zero chance or gambling mechanics.
- **User-to-user interaction:** Limited to order notes and structured support/issue messages (moderated, no open public chat).
- **Digital purchases / Physical goods:** Physical food & beverage delivery/takeaway; mobile money & cash-on-delivery handled outside Play Billing (physical goods exemption).

## 3. Versioning & Release Rule
- **`versionName`:** `1.0.0` for the pilot release (`app.config.ts`).
- **`versionCode`:** Auto-incremented by EAS (`autoIncrement: true` in `eas.json` production profile).
- **Play App Signing:** Enabled on Google Play Console for both `com.mlohub.app` and `com.mlohub.partner`.
- **App Links:** After uploading the first AAB to the Internal Testing track, copy the Play App Signing SHA-256 certificate fingerprint into `public/.well-known/assetlinks.json` and deploy web hosting so Android App Links verify `/o/`, `/restaurant/`, and `/partner/`.

## 4. Release Notes Template

### English (`en-US` / `en-GB`)
```text
MloHub Pilot v1.0.0:
- Browse verified Dar es Salaam restaurants and live menus
- Pin your exact delivery spot with nearby landmarks
- Pay securely via M-Pesa, Airtel Money, Mixx by Yas, HaloPesa, or Cash
- Track orders in real time with 4-digit delivery handoff verification
```

### Swahili (`sw`)
```text
MloHub Majaribio v1.0.0:
- Tazama migahawa iliyothibitishwa Dar es Salaam na menyu za moja kwa moja
- Weka pini ya mahali ulipo na alama za karibu
- Lipa kwa usalama kupitia M-Pesa, Airtel Money, Mixx by Yas, HaloPesa, au Taslimu
- Fuatilia oda yako moja kwa moja na msimbo wa tarakimu 4 wa kupokea
```
