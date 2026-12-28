export type FilterType = 'peaking' | 'lowshelf' | 'highshelf' | 'lowpass' | 'highpass';

export interface EqBand {
  id: string;
  enabled: boolean;
  type: FilterType;
  freq: number; // Hz (20 - 20000)
  gain: number; // dB (-18 to +18)
  q: number; // Quality factor (0.1 - 12)
}

export interface EqPreset {
  id: string;
  name: string;
  description: string;
  preampDb: number;
  bands: EqBand[];
  builtin?: boolean;
}

export interface BiquadCoeffs {
  b0: number;
  b1: number;
  b2: number;
  a1: number;
  a2: number;
}

export type TransportMode = 'simulator' | 'webhid' | 'bridge';

export type WorkspaceTab = 'equalizer' | 'device' | 'console' | 'bridge';

export interface HidLogEntry {
  id: string;
  timestamp: string;
  direction: 'TX' | 'RX' | 'INFO' | 'ERR';
  transport: TransportMode;
  reportId?: number;
  summary: string;
  hex: string;
}

export interface AlsaAltset {
  interfaceNum: number;
  altsetNum: number;
  format: string;
  channels: number;
  endpoint: string;
  rates: number[];
  bits: number;
  channelMap: string;
}

export interface ParsedDeviceInfo {
  usbid: string;
  vendorId: string;
  productId: string;
  productName: string;
  busPath: string;
  speed: string;
  playbackStatus: string;
  playbackFreqHz: number | null;
  playbackAltsets: AlsaAltset[];
  captureStatus: string;
  captureAltsets: AlsaAltset[];
  hidInterface: string;
  hidrawPath: string;
}

// Minimal WebHID type definitions so TypeScript compiles cleanly without extra @types packages
export interface WebHidDevice {
  vendorId: number;
  productId: number;
  productName: string;
  opened: boolean;
  collections: Array<{
    usagePage?: number;
    usage?: number;
    inputReports?: Array<{ reportId: number }>;
    outputReports?: Array<{ reportId: number }>;
    featureReports?: Array<{ reportId: number }>;
  }>;
  open(): Promise<void>;
  close(): Promise<void>;
  sendReport(reportId: number, data: BufferSource): Promise<void>;
  sendFeatureReport(reportId: number, data: BufferSource): Promise<void>;
  receiveFeatureReport(reportId: number): Promise<DataView>;
  addEventListener(type: 'inputreport', listener: (ev: WebHidInputReportEvent) => void): void;
  removeEventListener(type: 'inputreport', listener: (ev: WebHidInputReportEvent) => void): void;
}

export interface WebHidInputReportEvent {
  device: WebHidDevice;
  reportId: number;
  data: DataView;
}

export interface WebHidNavigator {
  hid?: {
    requestDevice(options: { filters: Array<{ vendorId?: number; productId?: number }> }): Promise<WebHidDevice[]>;
    getDevices(): Promise<WebHidDevice[]>;
  };
}

export interface DarcyAndroidBridge {
  isAvailable(): boolean;
  getDeviceStatus(): string;
  requestPermission(): void;
  readReportDescriptor(): string;
  sendPacket(hex: string): string;
}

declare global {
  interface Window {
    DarcyAndroid?: DarcyAndroidBridge;
  }
}
