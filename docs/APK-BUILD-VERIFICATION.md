# APK build verification

This change triggers the repository Android APK workflow against the current main branch so the BLE and native document-export updates are validated together. The workflow runs TypeScript validation, Vite build, Capacitor Android sync, Gradle assembleDebug, and uploads the SMART-CASHIER-360-APK artifact.
