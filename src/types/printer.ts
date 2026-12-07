export type ThermalPaperPresetId =
  | '58mm'
  | '80mm'
  | '110mm'
  | 'label_30x20'
  | 'label_40x30'
  | 'label_50x30'
  | 'label_58x40'
  | 'label_60x40'
  | 'label_50x50'
  | 'label_80x50'
  | 'label_100x75'
  | 'label_100x150'
  | 'custom';

export type PaperMode = 'continuous' | 'label';

export type PageOrientation = 'portrait' | 'landscape';

export type AutoFitMode =
  | 'fit_printable'
  | 'fit_width'
  | 'fit_height'
  | 'auto_scale'
  | 'none';

export type DarknessLevel = 'light' | 'normal' | 'dark' | 'extra_dark';

export type PrinterConnectionType =
  | 'ble'
  | 'classic_spp'
  | 'usb'
  | 'manufacturer_sdk';

export type ThermalPrinterProtocol = 'escpos' | 'tspl' | 'cpcl';

export interface ThermalPrinterProfile {
  id: string;
  name: string;
  connectionType: PrinterConnectionType;
  protocol: ThermalPrinterProtocol;
  paperPreset: ThermalPaperPresetId;
  paperMode: PaperMode;
  paperWidthMm: number;
  paperHeightMm: number;
  maxSupportedWidthMm: number;
  orientation: PageOrientation;
  marginTopMm: number;
  marginBottomMm: number;
  marginLeftMm: number;
  marginRightMm: number;
  lineSpacing: number; // 1.0 - 2.0
  fontScale: number; // 0.7 - 1.6
  imageScale: number; // 0.5 - 1.5
  textAlign: 'left' | 'center' | 'right';
  autoFitMode: AutoFitMode;
  maintainAspectRatio: boolean;
  darknessLevel: DarknessLevel;
  darknessValue: number; // 1 - 15 (TSPL density / threshold tuning)
  densityLevel: number; // 1 - 5 (dot heat / concentration)
  speed: number; // 1 - 5
  lastDeviceName?: string;
  updatedAt: string;
}

export interface PrinterCapabilityInfo {
  connectionType: PrinterConnectionType;
  title: string;
  supportedInWebApk: boolean;
  summary: string;
  protocols: string[];
  requirementNote: string;
}
