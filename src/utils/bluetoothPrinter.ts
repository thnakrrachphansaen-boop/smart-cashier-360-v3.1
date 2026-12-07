import { BluetoothPrinterSettings, PrinterProtocol } from '../types/label';
import { Capacitor } from '@capacitor/core';
import { BleClient } from '@capacitor-community/bluetooth-le';
import { ThermalPrinterProfile } from '../types/printer';
import { DARKNESS_PRESETS } from './printerStorage';

export interface ConnectedBluetoothPrinter {
  deviceName: string;
  deviceId: string;
  serviceUuid: string;
  characteristicUuid: string;
  connected: boolean;
}

interface BluetoothWebDevice {
  id: string;
  name?: string;
  gatt?: {
    connected: boolean;
    connect: () => Promise<BluetoothRemoteGATTServerLike>;
    disconnect: () => void;
  };
  addEventListener: (event: string, cb: () => void) => void;
}

interface BluetoothRemoteGATTServerLike {
  getPrimaryServices: () => Promise<BluetoothRemoteGATTServiceLike[]>;
}

interface BluetoothRemoteGATTServiceLike {
  uuid: string;
  getCharacteristics: () => Promise<BluetoothRemoteGATTCharacteristicLike[]>;
}

interface BluetoothRemoteGATTCharacteristicLike {
  uuid: string;
  properties: {
    write: boolean;
    writeWithoutResponse: boolean;
  };
  writeValue: (data: BufferSource) => Promise<void>;
  writeValueWithoutResponse?: (data: BufferSource) => Promise<void>;
}

const KNOWN_PRINTER_SERVICES = [
  '000018f0-0000-1000-8000-00805f9b34fb',
  '0000ff00-0000-1000-8000-00805f9b34fb',
  '49535343-fe7d-4ae5-8fa9-9fafd205e455',
  'e7810a71-73ae-499d-8c15-faa9aef0c3f2',
  '0000fee7-0000-1000-8000-00805f9b34fb',
  '0000ae30-0000-1000-8000-00805f9b34fb',
];

let activeDevice: BluetoothWebDevice | null = null;
let activeCharacteristic: BluetoothRemoteGATTCharacteristicLike | null = null;
let activeServiceUuid = '';
let activeNativeDeviceId = '';
let activeNativeDeviceName = '';
let activeNativeCharacteristicUuid = '';
let activeNativeWriteWithoutResponse = false;
let activeNativeConnected = false;
let activeNativeMtu = 23;

export function isWebBluetoothSupported(): boolean {
  if (Capacitor.isNativePlatform()) return true;
  return (
    typeof navigator !== 'undefined' &&
    'bluetooth' in navigator &&
    typeof (navigator as unknown as { bluetooth?: { requestDevice?: unknown } }).bluetooth
      ?.requestDevice === 'function'
  );
}

export function getActivePrinterState(): ConnectedBluetoothPrinter | null {
  if (activeNativeConnected && activeNativeDeviceId && activeNativeCharacteristicUuid) {
    return {
      deviceName: activeNativeDeviceName || 'เครื่องพิมพ์ BLE',
      deviceId: activeNativeDeviceId,
      serviceUuid: activeServiceUuid,
      characteristicUuid: activeNativeCharacteristicUuid,
      connected: true,
    };
  }
  if (!activeDevice || !activeCharacteristic || !activeDevice.gatt?.connected) {
    return null;
  }
  return {
    deviceName: activeDevice.name || 'เครื่องพิมพ์ BLE',
    deviceId: activeDevice.id,
    serviceUuid: activeServiceUuid,
    characteristicUuid: activeCharacteristic.uuid,
    connected: true,
  };
}

export async function connectBluetoothPrinter(
  onDisconnected?: () => void
): Promise<ConnectedBluetoothPrinter> {
  if (Capacitor.isNativePlatform()) {
    await BleClient.initialize({ androidNeverForLocation: true });
    const device = await BleClient.requestDevice({ services: KNOWN_PRINTER_SERVICES });
    try {
      try {
        await BleClient.connect(device.deviceId, (deviceId) => {
        if (activeNativeDeviceId === deviceId) {
          activeNativeConnected = false;
          activeNativeDeviceId = '';
          activeNativeCharacteristicUuid = '';
          activeServiceUuid = '';
          if (onDisconnected) onDisconnected();
        }
        });
      } catch (_firstConnectError) {
        // Android may retain a stale GATT connection from a previous attempt.
        await BleClient.disconnect(device.deviceId).catch(() => undefined);
        await BleClient.connect(device.deviceId, (deviceId) => {
          if (activeNativeDeviceId === deviceId) {
            activeNativeConnected = false;
            activeNativeDeviceId = '';
            activeNativeCharacteristicUuid = '';
            activeServiceUuid = '';
            if (onDisconnected) onDisconnected();
          }
        });
      }
      const services = await BleClient.getServices(device.deviceId);
      let selected: { serviceUuid: string; characteristicUuid: string; writeWithoutResponse: boolean } | null = null;
      for (const service of services) {
        for (const characteristic of service.characteristics) {
          if (characteristic.properties.write || characteristic.properties.writeWithoutResponse) {
            selected = {
              serviceUuid: service.uuid,
              characteristicUuid: characteristic.uuid,
              writeWithoutResponse: characteristic.properties.writeWithoutResponse,
            };
            break;
          }
        }
        if (selected) break;
      }
      if (!selected) {
        await BleClient.disconnect(device.deviceId);
        throw new Error('เชื่อมต่อได้แต่ไม่พบช่อง GATT สำหรับส่งข้อมูลพิมพ์ เครื่องพิมพ์อาจใช้ Bluetooth Classic หรือโปรโตคอลเฉพาะ');
      }
      activeDevice = null;
      activeCharacteristic = null;
      activeNativeDeviceId = device.deviceId;
      activeNativeDeviceName = device.name || 'เครื่องพิมพ์ BLE';
      activeServiceUuid = selected.serviceUuid;
      activeNativeCharacteristicUuid = selected.characteristicUuid;
      activeNativeWriteWithoutResponse = selected.writeWithoutResponse;
      activeNativeConnected = true;
      try {
        activeNativeMtu = await BleClient.getMtu(device.deviceId);
      } catch {
        activeNativeMtu = 23;
      }
      return {
        deviceName: activeNativeDeviceName,
        deviceId: activeNativeDeviceId,
        serviceUuid: selected.serviceUuid,
        characteristicUuid: selected.characteristicUuid,
        connected: true,
      };
    } catch (error) {
      await BleClient.disconnect(device.deviceId).catch(() => undefined);
      activeNativeConnected = false;
      activeNativeDeviceId = '';
      activeNativeCharacteristicUuid = '';
      activeServiceUuid = '';
      throw error;
    }
  }

  if (!isWebBluetoothSupported()) {
    throw new Error(
      'เบราว์เซอร์หรือ WebView นี้ไม่รองรับ Web Bluetooth BLE (สำหรับเครื่องพิมพ์ Bluetooth Classic SPP, USB หรือ NIIMBOT ที่ใช้โปรโตคอลเฉพาะ ต้องใช้ Native Android Plugin/SDK)'
    );
  }

  const bt = (
    navigator as unknown as {
      bluetooth: {
        requestDevice: (opts: {
          acceptAllDevices?: boolean;
          optionalServices?: string[];
        }) => Promise<BluetoothWebDevice>;
      };
    }
  ).bluetooth;

  const device = await bt.requestDevice({
    acceptAllDevices: true,
    optionalServices: KNOWN_PRINTER_SERVICES,
  });

  if (!device.gatt) {
    throw new Error('อุปกรณ์นี้ไม่รองรับ BLE GATT');
  }

  const server = await device.gatt.connect();
  const services = await server.getPrimaryServices();

  let foundChar: BluetoothRemoteGATTCharacteristicLike | null = null;
  let foundServiceUuid = '';

  for (const service of services) {
    const chars = await service.getCharacteristics();
    for (const ch of chars) {
      if (ch.properties.write || ch.properties.writeWithoutResponse) {
        foundChar = ch;
        foundServiceUuid = service.uuid;
        break;
      }
    }
    if (foundChar) break;
  }

  if (!foundChar) {
    device.gatt.disconnect();
    throw new Error(
      'ไม่พบ GATT Write Characteristic สำหรับส่งข้อมูลพิมพ์ (เครื่องพิมพ์อาจใช้ Bluetooth Classic SPP หรือโปรโตคอลเฉพาะผู้ผลิต)'
    );
  }

  activeDevice = device;
  activeCharacteristic = foundChar;
  activeServiceUuid = foundServiceUuid;

  device.addEventListener('gattserverdisconnected', () => {
    activeCharacteristic = null;
    if (onDisconnected) onDisconnected();
  });

  return {
    deviceName: device.name || 'เครื่องพิมพ์ BLE',
    deviceId: device.id,
    serviceUuid: foundServiceUuid,
    characteristicUuid: foundChar.uuid,
    connected: true,
  };
}

export function disconnectBluetoothPrinter(): void {
  if (activeNativeDeviceId) {
    const deviceId = activeNativeDeviceId;
    activeNativeConnected = false;
    activeNativeDeviceId = '';
    activeNativeDeviceName = '';
    activeNativeCharacteristicUuid = '';
    activeNativeWriteWithoutResponse = false;
    activeServiceUuid = '';
    void BleClient.disconnect(deviceId).catch(() => undefined);
  }
  try {
    activeDevice?.gatt?.disconnect();
  } catch {
    // Ignore
  }
  activeDevice = null;
  activeCharacteristic = null;
  activeServiceUuid = '';
}

/**
 * Convert an HTMLCanvasElement into 1-bit monochrome packed bytes (MSB first)
 * using the configured darkness threshold luminance.
 */
function canvasToMonochromeBitmap(
  canvas: HTMLCanvasElement,
  thresholdLum = 150,
  maxWidthPx?: number
): {
  widthBytes: number;
  widthPx: number;
  heightPx: number;
  bytes: Uint8Array;
} {
  let targetW = canvas.width;
  let targetH = canvas.height;
  if (maxWidthPx && maxWidthPx > 0 && canvas.width > maxWidthPx + 4) {
    const ratio = maxWidthPx / canvas.width;
    targetW = maxWidthPx;
    targetH = Math.max(8, Math.round(canvas.height * ratio));
  }
  const widthPx = Math.ceil(targetW / 8) * 8;
  const heightPx = targetH;
  const widthBytes = widthPx / 8;

  const tempCanvas = document.createElement('canvas');
  tempCanvas.width = widthPx;
  tempCanvas.height = heightPx;
  const ctx = tempCanvas.getContext('2d');
  if (!ctx) throw new Error('ไม่สามารถเตรียมภาพบิตแมปได้');
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, widthPx, heightPx);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(canvas, 0, 0, targetW, targetH);

  const imgData = ctx.getImageData(0, 0, widthPx, heightPx).data;
  const bytes = new Uint8Array(widthBytes * heightPx);

  for (let y = 0; y < heightPx; y++) {
    for (let xByte = 0; xByte < widthBytes; xByte++) {
      let byteVal = 0;
      for (let bit = 0; bit < 8; bit++) {
        const x = xByte * 8 + bit;
        const idx = (y * widthPx + x) * 4;
        const lum = 0.299 * imgData[idx] + 0.587 * imgData[idx + 1] + 0.114 * imgData[idx + 2];
        if (lum < thresholdLum) {
          byteVal |= 1 << (7 - bit);
        }
      }
      bytes[y * widthBytes + xByte] = byteVal;
    }
  }

  return { widthBytes, widthPx, heightPx, bytes };
}

function concatUint8Arrays(chunks: Uint8Array[]): Uint8Array {
  const total = chunks.reduce((s, c) => s + c.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.length;
  }
  return out;
}

export function buildCommandBytesFromProfile(
  canvas: HTMLCanvasElement,
  profile: ThermalPrinterProfile,
  copies = 1
): Uint8Array {
  const encoder = new TextEncoder();
  const preset = DARKNESS_PRESETS[profile.darknessLevel] || DARKNESS_PRESETS.normal;
  const thresholdLum = Math.max(
    80,
    Math.min(225, Math.round((preset.thresholdLum + (profile.darknessValue - 8) * 4 + (profile.densityLevel - 3) * 8)))
  );
  const effectiveWidthMm =
    profile.paperMode === 'label' && profile.orientation === 'landscape'
      ? Math.max(profile.paperWidthMm, profile.paperHeightMm)
      : profile.paperMode === 'label' && profile.orientation === 'portrait'
      ? Math.min(profile.paperWidthMm, profile.paperHeightMm)
      : profile.paperWidthMm;
  const clampedMm = Math.min(profile.maxSupportedWidthMm || 110, Math.max(20, effectiveWidthMm));
  const targetDots = Math.round(clampedMm * 8);
  const bmp = canvasToMonochromeBitmap(canvas, thresholdLum, targetDots);
  const safeCopies = Math.max(1, Math.min(50, Math.round(copies)));

  if (profile.protocol === 'tspl') {
    const density = Math.max(1, Math.min(15, Math.round((preset.tsplDensity + profile.darknessValue) / 2)));
    const gapLine = profile.paperMode === 'continuous' ? 'GAP 0 mm, 0 mm\r\n' : 'GAP 2 mm, 0 mm\r\n';
    const header = encoder.encode(
      `SIZE ${profile.paperWidthMm} mm, ${profile.paperHeightMm} mm\r\n` +
        gapLine +
        `DENSITY ${density}\r\n` +
        `SPEED ${Math.max(1, Math.min(5, profile.speed))}\r\n` +
        `CLS\r\n` +
        `BITMAP 0,0,${bmp.widthBytes},${bmp.heightPx},0,`
    );
    const tsplBitmap = new Uint8Array(bmp.bytes.length);
    for (let i = 0; i < bmp.bytes.length; i++) {
      tsplBitmap[i] = bmp.bytes[i] ^ 0xff;
    }
    const footer = encoder.encode(`\r\nPRINT ${safeCopies},1\r\n`);
    return concatUint8Arrays([header, tsplBitmap, footer]);
  }

  if (profile.protocol === 'cpcl') {
    const hexRows: string[] = [];
    for (let i = 0; i < bmp.bytes.length; i++) {
      hexRows.push(bmp.bytes[i].toString(16).toUpperCase().padStart(2, '0'));
    }
    const toneVal = Math.max(0, Math.min(200, Math.round(preset.escposHeat * 0.8 + profile.densityLevel * 10)));
    const cmd =
      `! 0 203 203 ${bmp.heightPx} ${safeCopies}\r\n` +
      `TONE ${toneVal}\r\n` +
      `SPEED ${Math.max(1, Math.min(5, profile.speed))}\r\n` +
      `PAGE-WIDTH ${bmp.widthPx}\r\n` +
      `EG ${bmp.widthBytes} ${bmp.heightPx} 0 0 ${hexRows.join('')}\r\n` +
      (profile.paperMode === 'label' ? 'FORM\r\n' : '') +
      `PRINT\r\n`;
    return encoder.encode(cmd);
  }

  // ESC/POS: ESC @ (init) + ESC 7 n1 n2 n3 (print density & heat settings) + GS v 0 raster image
  const xL = bmp.widthBytes & 0xff;
  const xH = (bmp.widthBytes >> 8) & 0xff;
  const yL = bmp.heightPx & 0xff;
  const yH = (bmp.heightPx >> 8) & 0xff;
  const initCmd = new Uint8Array([0x1b, 0x40]);
  const maxDots = Math.max(4, Math.min(15, profile.densityLevel + 5));
  const heatingTime = Math.max(40, Math.min(240, preset.escposHeat));
  const heatInterval = 2;
  const heatCmd = new Uint8Array([0x1b, 0x37, maxDots, heatingTime, heatInterval]);
  const rasterHeader = new Uint8Array([0x1d, 0x76, 0x30, 0x00, xL, xH, yL, yH]);
  const feedCmd = new Uint8Array([0x1b, 0x64, 0x03]);
  const singleLabel = concatUint8Arrays([initCmd, heatCmd, rasterHeader, bmp.bytes, feedCmd]);
  const allCopies: Uint8Array[] = [];
  for (let c = 0; c < safeCopies; c++) {
    allCopies.push(singleLabel);
  }
  return concatUint8Arrays(allCopies);
}

export function buildPrinterCommandBytes(
  canvas: HTMLCanvasElement,
  settings: BluetoothPrinterSettings,
  copies = 1
): Uint8Array {
  const bridged: ThermalPrinterProfile = {
    id: 'legacy-bridge',
    name: 'Legacy Profile',
    connectionType: 'ble',
    protocol: settings.protocol,
    paperPreset: 'custom',
    paperMode: 'label',
    paperWidthMm: settings.paperWidthMm,
    paperHeightMm: settings.paperHeightMm,
    maxSupportedWidthMm: 110,
    orientation: 'landscape',
    marginTopMm: 0,
    marginBottomMm: 0,
    marginLeftMm: 0,
    marginRightMm: 0,
    lineSpacing: 1.15,
    fontScale: 1,
    imageScale: 1,
    textAlign: 'left',
    autoFitMode: 'none',
    maintainAspectRatio: true,
    darknessLevel:
      settings.darkness <= 5
        ? 'light'
        : settings.darkness >= 13
        ? 'extra_dark'
        : settings.darkness >= 10
        ? 'dark'
        : 'normal',
    darknessValue: settings.darkness,
    densityLevel: 3,
    speed: settings.speed,
    updatedAt: new Date().toISOString(),
  };
  return buildCommandBytesFromProfile(canvas, bridged, copies);
}

async function writeBlePayload(
  payload: Uint8Array,
  onCancelCheck?: () => boolean
): Promise<void> {
  if (activeNativeConnected && activeNativeDeviceId && activeNativeCharacteristicUuid) {
    const deviceId = activeNativeDeviceId;
    const serviceUuid = activeServiceUuid;
    const characteristicUuid = activeNativeCharacteristicUuid;
    const chunkSize = Math.max(20, Math.min(180, activeNativeMtu - 3));
    for (let offset = 0; offset < payload.length; offset += chunkSize) {
      if (onCancelCheck?.()) throw new Error('ผู้ใช้ยกเลิกการพิมพ์แล้ว');
      if (!activeNativeConnected || activeNativeDeviceId !== deviceId) {
        throw new Error('การเชื่อมต่อเครื่องพิมพ์ BLE หลุดระหว่างส่งข้อมูล');
      }
      const chunk = payload.slice(offset, offset + chunkSize);
      const view = new DataView(chunk.buffer, chunk.byteOffset, chunk.byteLength);
      if (activeNativeWriteWithoutResponse) {
        await BleClient.writeWithoutResponse(deviceId, serviceUuid, characteristicUuid, view);
      } else {
        await BleClient.write(deviceId, serviceUuid, characteristicUuid, view);
      }
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
    return;
  }
  if (!activeCharacteristic || !activeDevice?.gatt?.connected) {
    throw new Error('ยังไม่ได้เชื่อมต่อเครื่องพิมพ์ Bluetooth');
  }
  const chunkSize = 100;
  for (let offset = 0; offset < payload.length; offset += chunkSize) {
    if (onCancelCheck?.()) {
      throw new Error('ผู้ใช้ยกเลิกการพิมพ์แล้ว');
    }
    const slice = payload.slice(offset, offset + chunkSize);
    if (activeCharacteristic.properties.writeWithoutResponse && activeCharacteristic.writeValueWithoutResponse) {
      await activeCharacteristic.writeValueWithoutResponse(slice);
    } else {
      await activeCharacteristic.writeValue(slice);
    }
    await new Promise((r) => setTimeout(r, 15));
  }
}

export async function printCanvasWithProfile(
  canvas: HTMLCanvasElement,
  profile: ThermalPrinterProfile,
  copies = 1,
  onCancelCheck?: () => boolean
): Promise<void> {
  const bytes = buildCommandBytesFromProfile(canvas, profile, copies);
  await writeBlePayload(bytes, onCancelCheck);
}

export async function printLabelViaBluetooth(
  canvas: HTMLCanvasElement,
  settings: BluetoothPrinterSettings,
  copies = 1
): Promise<void> {
  const bytes = buildPrinterCommandBytes(canvas, settings, copies);
  await writeBlePayload(bytes);
}

export async function printBluetoothTestLabel(
  settings: BluetoothPrinterSettings | ThermalPrinterProfile
): Promise<void> {
  const widthMm = settings.paperWidthMm || 58;
  const heightMm = 'paperMode' in settings && settings.paperMode === 'continuous' ? 36 : settings.paperHeightMm || 30;
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(widthMm * 8);
  canvas.height = Math.round(heightMm * 8);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('ไม่สามารถสร้างหน้าทดสอบพิมพ์ได้');
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.strokeStyle = '#000000';
  ctx.lineWidth = 3;
  ctx.strokeRect(4, 4, canvas.width - 8, canvas.height - 8);
  ctx.fillStyle = '#000000';
  ctx.textAlign = 'center';
  ctx.font = 'bold 20px sans-serif';
  ctx.fillText('SMART CASHIER 360', canvas.width / 2, canvas.height / 2 - 12);
  ctx.font = '14px sans-serif';
  ctx.fillText(
    `TEST ${settings.protocol.toUpperCase()} (${widthMm}x${heightMm}mm)`,
    canvas.width / 2,
    canvas.height / 2 + 16
  );

  if ('darknessLevel' in settings) {
    await printCanvasWithProfile(canvas, settings, 1);
  } else {
    await printLabelViaBluetooth(canvas, settings, 1);
  }
}

export const PROTOCOL_LABELS: Record<PrinterProtocol, string> = {
  tspl: 'TSPL (เครื่องพิมพ์ฉลากสติกเกอร์)',
  escpos: 'ESC/POS (เครื่องพิมพ์ใบเสร็จ/ความร้อน)',
  cpcl: 'CPCL (เครื่องพิมพ์พกพา BLE)',
};
