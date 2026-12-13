# MloHub Kitchen Thermal Printers Guide

This document lists the printing modes supported by MloHub Partner Portal (`Order settings`), tested thermal printer profiles, and how to test printing on desktop and Android Chrome.

## Supported Printing Modes

| Mode | Paper Widths | Platforms | Notes |
| --- | --- | --- | --- |
| **Browser Print (HTML)** | `58 mm`, `80 mm` | Desktop Chrome/Edge/Safari, Android Chrome | Works with any USB/LAN/OS-installed thermal printer. Use Chrome `--kiosk --kiosk-printing` for silent one-tap printing on a dedicated kitchen PC/tablet. |
| **Bluetooth BLE (ESC/POS)** | `58 mm` (32 cols), `80 mm` (48 cols) | Android Chrome (Web Bluetooth) | Uses `buildKitchenTicketEscPos` (`ESC @`, `GS ! 0x11`, `GS V 66 0`). **Important:** Many low-cost 58 mm printers in Tanzania use *Classic Bluetooth (SPP)* rather than BLE — those require the native MloHub Partner app (Phase 9) or Browser Print via an OS Bluetooth print spooler. |

## Tested Printer Profiles & Verification Matrix

| Model / Profile | Width | Interface | Mode | Status & Test Method |
| --- | --- | --- | --- | --- |
| **Xprinter XP-80T / XP-N160II** | `80 mm` | USB / LAN | Browser Print + Chrome Kiosk | Verified via `buildKitchenTicketHtml(80mm)` + ESC/POS 48-column golden byte test (`tests/p36PrintingAndSignup.test.ts`). |
| **Epson TM-T20III / TM-T82** | `80 mm` | USB / Ethernet | Browser Print + ESC/POS | Standard ESC/POS init (`1B 40`), bold (`1B 45`), double-size (`1D 21 11`), partial cut (`1D 56 42 00`). |
| **Rongta RPP02N / Generic BLE 58 mm** | `58 mm` | BLE (`000018f0` / `0000ff00`) | Web Bluetooth BLE | Verified 32-column ESC/POS wrapping and 100-byte GATT chunked writes (`utils/webBluetoothPrinter.ts`). |
| **Goojprt PT-210 / Classic BT 58 mm** | `58 mm` | Classic Bluetooth (SPP) | Native Partner App (Phase 9) | Classic SPP is not accessible from Web Bluetooth; UI displays an explicit notice directing owners to Browser Print or the Partner app. |

## Privacy & Ticket Rules (Enforced in Code + Golden Tests)
- Customer phone numbers are **never** printed on kitchen tickets (and any phone pattern inside notes/area is redacted).
- Delivery tickets print **area and landmark only** (never private street numbers or phone numbers).
- Ticket language (`SW` or `EN`) and paper width (`58 mm` or `80 mm`) are stored per branch in `restaurant_branches`.
- Every reprint increments `orders.print_count` via `increment_order_print_count_secure` and labels the ticket `REPRINT #N` / `NAKALA #N`.

## How to Run a Test Print
1. Open **Restaurant Portal → More → Settings → Order settings**.
2. Choose **Browser print** or **Bluetooth BLE**, select **58 mm** or **80 mm**, and select **Swahili** or **English**.
3. Tap **Test print** (`Chapisha jaribio`) to verify paper alignment, cut, and readability.
