# Printer compatibility

## Android BLE GATT

SMART CASHIER 360 now uses the Capacitor BLE client on Android to request a BLE device, connect to its GATT server, discover writable characteristics, and send the existing ESC/POS, TSPL, or CPCL byte stream in MTU-aware chunks.

The generic transport only works when the printer advertises one of the service UUIDs configured in `src/utils/bluetoothPrinter.ts` and exposes a writable GATT characteristic. A successful connection does not by itself prove that the printer understands the selected command language.

## Not covered by the generic BLE transport

- Bluetooth Classic SPP and USB printing require separate native transports.
- NIIMBOT printers may use model-specific BLE services, packet framing, authentication, or proprietary commands. Confirm the exact model and its supported protocol before enabling a NIIMBOT-specific print path.
- Do not select TSPL/ESC-POS/CPCL unless the printer manual confirms that protocol.

## Export

PDF, PNG, and JPG exports use Capacitor Filesystem and Share on native Android. Web/PWA continues to use browser file downloads.
