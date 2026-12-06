# 💸 PocketVault

A private, mobile-first **Progressive Web App (PWA)** for personal expense tracking, goal locking, and IOU management—built with vanilla HTML/CSS/JS and synced in real time via **Firebase**.

🔗 **Live App:** [kartikmanchan21.github.io/Pocket-Vault](https://kartikmanchan21.github.io/Pocket-Vault/)

---

## ✨ Key Features

- **Smart Safe-to-Spend Math:** Calculates your true disposable balance in real time:
  $$\text{Safe to Spend} = (\text{UPI} + \text{Wallet Cash}) - \text{Locked Goals} - \text{Unsettled IOUs}$$
  Includes a live **Daily Safe Allowance** indicator counting down to your next cycle reset.
- **3-Bucket Wallet Architecture:**
  - **UPI / Bank** & **Wallet Cash** for everyday spending.
  - **Emergency Stash** (blurred by default with a *Peek* toggle) excluded from daily spending math.
- **Instant Goal Vaults:** Lock funds aside for upcoming goals so they aren't accidentally spent, then convert them into an expense in one tap with **Spend Goal**.
- **IOU Ledger (Lent & Borrowed):** Track money lent to or borrowed from friends with automatic Safe-to-Spend deductions and one-tap **Settle** updates.
- **Custom Monthly Cycle Reset:** Set any reset day (`1–28`) and choose to either **Carry Over** remaining balances or **Wipe & Start Fresh** every month.
- **Privacy & Theme Controls:** One-tap **Privacy Blur (`👁️`)** to hide balances in public, plus **OLED Pure-Black Dark Mode** and **Light Mode**.
- **Profile & Account Management:** Custom display name, avatar/photo upload, password reset emails, and permanent account deletion.
- **Offline-First & Portable Data:** Works offline via Service Worker caching, syncs across devices automatically, and supports **CSV** and **JSON** export/restore.

---

## 🛠️ Tech Stack

- **Frontend:** Vanilla HTML5, CSS3 (Custom Properties), ES6+ JavaScript Modules (zero build tools or bundlers)
- **Backend & Sync:** Firebase Authentication (Email/Password) & Cloud Firestore (Real-time `onSnapshot` sync)
- **PWA & Hosting:** Web App Manifest, Network-First Service Worker (`sw.js`), GitHub Pages

---

## 📂 Project Structure

```text
Pocket-Vault/
├── index.html           # App shell, modals, and tab views
├── style.css            # Pure-black OLED dark & light mode themes
├── firebase-config.js   # Firebase SDK initialization & persistence
├── app.js               # Safe-to-Spend engine, Firestore sync & UI logic
├── manifest.json        # PWA home-screen installation metadata
├── sw.js                # Offline caching service worker
└── README.md            # Project documentation
