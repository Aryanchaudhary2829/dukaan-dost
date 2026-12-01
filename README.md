# Dukaan Dost

## Introduction
Dukaan Dost is a lightweight, client‑side web application that helps small Indian shopkeepers manage customers, credit (Udhar) and payment (Jama) transactions through a natural‑language voice interface. The app runs entirely in the browser, stores data locally, and can be containerised for easy deployment.

---

## Problem Statement
Small shop owners often struggle with:
- Keeping accurate records of credit given to customers and payments received.
- Switching between multiple languages (Gujarati, Hindi, English) while interacting with a digital ledger.
- Maintaining a simple, fast, and offline‑first solution without the need for a backend or internet connectivity.

---

## Proposed Solution
Dukaan Dost provides a **multilingual voice‑driven ledger** that:
- Recognises spoken commands in Gujarati, Hindi, or English via the browser‑native Web Speech API.
- Parses the intent, extracts customer names and amounts, and updates a local ledger stored in `localStorage`.
- Offers a clean UI for manual customer and transaction management, a business‑intelligence dashboard, and CSV export for external reporting.

---

## Main Features
- **Multilingual Voice Assistant** – Natural‑language commands are processed in real time.
- **Gujarati, Hindi, and English Support** – Speech recognition and parsing work for all three languages.
- **Customer Management** – Add, edit, search, and view individual customer profiles.
- **Udhar (Credit) & Jama (Payment) Transactions** – Record credit given and payments received, automatically adjusting balances.
- **Customer Ledger** – View a full transaction history per customer with undo capability.
- **Business‑Intelligence Dashboard** – Summarises total credit, payments, outstanding balances, and key activity metrics.
- **CSV Export** – Download the entire transaction history as a CSV file for external use.

---

## Technology Stack
- **React** – UI components and state management.
- **Vite** – Fast development server and production bundler.
- **JavaScript** – Core application logic.
- **Web Speech API** – Browser‑native speech recognition and synthesis.
- **LocalStorage** – Persistent, client‑side data storage.
- **Docker** – Containerised deployment for hackathon submission.

---

## Installation
```bash
# Clone the repository (if not already present)
git clone <repository‑url>
cd dukaan-dost

# Install dependencies
npm install
```

---

## Docker Setup
```bash
# Build and run the container
docker compose up --build
```
The application will be served on **http://localhost:3000**.

---

## Access URL
```
http://localhost:3000
```
Open the above URL in a modern browser (Chrome, Edge, or Firefox) that supports the Web Speech API.

---

## Development Commands
```bash
# Start the development server with hot‑reloading
npm run dev

# Run the test suite
npm test

# Build the production bundle
npm run build
```

---

## Project Architecture
```
dukaan-dost/
├─ public/                # Static assets (favicon, index.html)
├─ src/
│  ├─ components/        # React components (Dashboard, CustomerList, VoiceControls, …)
│  ├─ utils/
│  │   └─ parser.js      # Natural‑language intent parser and number normalisation
│  ├─ App.jsx             # Root component and routing
│  ├─ main.jsx            # Entry point – mounts React app
│  └─ styles.css          # Global styling
├─ tests/                 # Jest test suite covering parser, UI logic and utilities
├─ Dockerfile             # Production container definition
├─ docker-compose.yml     # Docker compose configuration
├─ .dockerignore          # Files excluded from the image
├─ package.json           # Dependencies and scripts
└─ README.md              # This document
```
The **parser** module performs language‑specific number conversion (Arabic → Gujarati/Hindi digits → ASCII), extracts customer names, and determines the transaction type. All state updates flow through React hooks and are persisted to `localStorage` after each operation.

---

## Future Improvements
- **Improved NLP** – Integrate a lightweight intent‑matching library to handle more varied phrasing.
- **Progressive Web App (PWA) Support** – Enable offline installation and native‑like experience on mobile devices.
- **Enhanced Reporting** – Add graphical charts (e.g., bar or line charts) for visual trend analysis without heavy dependencies.
- **User‑Defined Categories** – Allow shopkeepers to tag transactions (e.g., “goods”, “services”).
- **Accessibility Enhancements** – Keyboard navigation shortcuts and ARIA labels for better accessibility.

---

## License
© 2026 Dukaan Dost. All Rights Reserved.

Dukaan Dost and its original source code, software implementation, system architecture, UI designs, branding, documentation, and associated project materials are proprietary intellectual property of their respective owner.

No person or organization may copy, reproduce, modify, redistribute, publish, sell, sublicense, or commercially exploit these materials without prior written authorization from the owner, except as permitted by applicable law.

Customer data is stored locally in the browser's `localStorage` and never transmitted to external servers.

Voice commands are processed locally using the Web Speech API; no audio is sent to any server.

For permission requests, contact connectaryann.ai@gmail.com.

---

*Prepared for the Hackathon Submission – 30 Nov 2026*