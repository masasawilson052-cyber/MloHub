# MloHub Kitchen 80 mm Ticket Printing & Chrome Kiosk Setup

The MloHub Kitchen Board prints 80 mm thermal kitchen tickets with large text (order number, short code, type, items, modifiers, notes, and EAT timestamp). Customer phone numbers are **never** printed; delivery addresses are printed **only** on Delivery tickets.

---

## 1. Normal Browser Behaviour (Important)

- On standard Chrome / Edge / Safari, clicking **Print** or enabling **Auto-print new orders** opens the browser's print dialog for every ticket.
- Standard web browsers intentionally block silent printing for security — **silent auto-printing does not work in a normal browser window**.
- On Android/iOS phones and tablets, MloHub uses `expo-print`, which opens the native OS print sheet (connected to your Wi-Fi / Bluetooth thermal printer service).

---

## 2. True Silent Auto-Printing on a Dedicated Kitchen PC / Tablet (Chrome Kiosk Mode)

To print every new paid order automatically with **no print dialog**, dedicate a Chrome shortcut on the kitchen Windows/Linux/macOS machine:

### Step 1: Set your 80 mm thermal printer as the OS Default Printer
- **Windows:** Settings -> Bluetooth & devices -> Printers & scanners -> select your 80 mm thermal printer (e.g. Epson TM-T20 / Xprinter XP-80) -> **Set as default**.
- Set the printer's default paper size to **80 mm x Receipt / Roll (Continuous)** with **0–2 mm margins** and **no headers/footers**.

### Step 2: Launch Chrome in Kiosk Printing Mode
Close all existing Chrome windows, then launch Chrome with `--kiosk --kiosk-printing`:

**Windows (PowerShell / Desktop Shortcut Target):**
```powershell
"C:\Program Files\Google\Chrome\Application\chrome.exe" --kiosk --kiosk-printing "https://<YOUR-PORTAL-HOST>/restaurant-portal"
```

**Linux / Raspberry Pi Kitchen Display:**
```bash
google-chrome --kiosk --kiosk-printing "https://<YOUR-PORTAL-HOST>/restaurant-portal"
```

### Step 3: Start Shift & Enable Auto-Print
1. Tap **Start shift** / **Anza zamu** (unlocks audio, voice announcements, and screen wake lock).
2. Open the **Kitchen Board** tab.
3. Turn on **Auto-print new orders** / **Chapisha kiotomatiki**.
4. Tap **Print** on a test order to verify alignment on your 80 mm paper roll.
