import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Download,
  Headphones,
  Plus,
  RotateCcw,
  Save,
  Send,
  Trash2,
  Upload,
  Usb,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type {
  EqBand,
  EqPreset,
  FilterType,
  HidLogEntry,
  ParsedDeviceInfo,
  TransportMode,
  WebHidDevice,
  WebHidInputReportEvent,
  WebHidNavigator,
  WorkspaceTab,
} from './types';
import {
  coeffToFixedHex,
  computeBiquad,
  computePeakGainDb,
  createDefaultBand,
  formatFreq,
  recommendPreampDb,
} from './lib/biquad';
import {
  BUILTIN_PRESETS,
  exportToAutoEqText,
  loadCustomPresets,
  parseAutoEqText,
  saveCustomPresets,
} from './lib/presets';
import { buildBandStageFrame, bytesToHex, simulateReply } from './lib/protocol';
import { DEFAULT_ALSA_DUMP, parseAlsaDump } from './lib/alsaParser';
import { audioPreview } from './lib/audioPreview';
import { FreqResponseChart } from './components/FreqResponseChart';
import { DeviceInfoView } from './components/DeviceInfoView';
import { HidConsoleView } from './components/HidConsoleView';
import { RootBridgeView } from './components/RootBridgeView';

function timeNow(): string {
  const d = new Date();
  return d.toTimeString().slice(0, 8);
}

const FILTER_TYPES: Array<{ value: FilterType; label: string }> = [
  { value: 'peaking', label: 'Peak' },
  { value: 'lowshelf', label: 'Low Shelf' },
  { value: 'highshelf', label: 'High Shelf' },
  { value: 'lowpass', label: 'Low Pass' },
  { value: 'highpass', label: 'High Pass' },
];

export function App() {
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('equalizer');
  const [transport, setTransport] = useState<TransportMode>('simulator');
  const [deviceInfo, setDeviceInfo] = useState<ParsedDeviceInfo>(() =>
    parseAlsaDump(DEFAULT_ALSA_DUMP)
  );

  const [customPresets, setCustomPresets] = useState<EqPreset[]>(() => loadCustomPresets());
  const allPresets = useMemo(() => [...BUILTIN_PRESETS, ...customPresets], [customPresets]);
  const [activePresetId, setActivePresetId] = useState<string>('kz-c04-balanced');

  const [bands, setBands] = useState<EqBand[]>(() =>
    BUILTIN_PRESETS[1].bands.map((b) => ({ ...b }))
  );
  const [preampDb, setPreampDb] = useState<number>(BUILTIN_PRESETS[1].preampDb);
  const [autoPreamp, setAutoPreamp] = useState<boolean>(true);
  const [bypass, setBypass] = useState<boolean>(false);
  const [showIndividual, setShowIndividual] = useState<boolean>(true);
  const [sampleRate, setSampleRate] = useState<number>(96000);
  const [selectedBandId, setSelectedBandId] = useState<string | null>(
    BUILTIN_PRESETS[1].bands[0].id
  );
  const [showCoeffs, setShowCoeffs] = useState<boolean>(false);
  const [auditioning, setAuditioning] = useState<boolean>(false);
  const [saveDialogOpen, setSaveDialogOpen] = useState<boolean>(false);
  const [newPresetName, setNewPresetName] = useState<string>('');
  const [toast, setToast] = useState<string | null>(null);

  const [webHidDevice, setWebHidDevice] = useState<WebHidDevice | null>(null);
  const [logs, setLogs] = useState<HidLogEntry[]>([
    {
      id: 'init-1',
      timestamp: timeNow(),
      direction: 'INFO',
      transport: 'simulator',
      summary: 'Profile Loaded',
      hex: '31B2:0313 KTMicro KZ Acoustics C04 (bcdDevice 0003, /dev/hidraw0)',
    },
  ]);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const webHidNav = navigator as unknown as WebHidNavigator;
  const webHidSupported = Boolean(webHidNav.hid);

  const showToast = (message: string) => {
    setToast(message);
    window.setTimeout(() => {
      setToast((prev) => (prev === message ? null : prev));
    }, 3000);
  };

  const addLog = (entry: Omit<HidLogEntry, 'id' | 'timestamp'>) => {
    setLogs((prev) => [
      {
        ...entry,
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        timestamp: timeNow(),
      },
      ...prev.slice(0, 149),
    ]);
  };

  // Auto-preamp adjustment
  const peakDb = useMemo(() => computePeakGainDb(bands, sampleRate), [bands, sampleRate]);
  const effectivePreampDb = autoPreamp ? recommendPreampDb(bands, sampleRate) : preampDb;
  const netPeakDb = bypass ? 0 : peakDb + effectivePreampDb;

  // Keep Web Audio audition synchronized
  useEffect(() => {
    if (auditioning) {
      audioPreview.update(bands, effectivePreampDb, bypass);
    }
  }, [bands, effectivePreampDb, bypass, auditioning]);

  useEffect(() => {
    return () => {
      audioPreview.stop();
    };
  }, []);

  // Listen to WebHID input reports when connected
  useEffect(() => {
    if (!webHidDevice) return;
    const onInputReport = (ev: WebHidInputReportEvent) => {
      const bytes = new Uint8Array(ev.data.buffer, ev.data.byteOffset, ev.data.byteLength);
      addLog({
        direction: 'RX',
        transport: 'webhid',
        reportId: ev.reportId,
        summary: `Input Report 0x${ev.reportId.toString(16).toUpperCase()}`,
        hex: bytesToHex(bytes),
      });
    };
    webHidDevice.addEventListener('inputreport', onInputReport);
    return () => {
      webHidDevice.removeEventListener('inputreport', onInputReport);
    };
  }, [webHidDevice]);

  const handleToggleAudition = () => {
    if (auditioning) {
      audioPreview.stop();
      setAuditioning(false);
    } else {
      audioPreview.start(bands, effectivePreampDb, bypass);
      setAuditioning(true);
    }
  };

  const handleConnectWebHid = async () => {
    if (window.DarcyAndroid?.isAvailable()) {
      window.DarcyAndroid.requestPermission();
      setTransport('bridge');
      const status = window.DarcyAndroid.getDeviceStatus();
      const rdesc = window.DarcyAndroid.readReportDescriptor();
      addLog({
        direction: 'INFO',
        transport: 'bridge',
        summary: 'Android USB Host',
        hex: status,
      });
      if (rdesc && !rdesc.startsWith('ERR:')) {
        addLog({
          direction: 'RX',
          transport: 'bridge',
          summary: 'Report Descriptor (If3)',
          hex: rdesc,
        });
        showToast('Read HID Report Descriptor via Android USB Host.');
      } else {
        showToast(rdesc ? rdesc.slice(4).trim() : 'Requested USB permission.');
      }
      return;
    }

    if (webHidDevice) {
      try {
        await webHidDevice.close();
      } catch {
        // ignore
      }
      setWebHidDevice(null);
      setTransport('simulator');
      addLog({
        direction: 'INFO',
        transport: 'simulator',
        summary: 'WebHID Disconnected',
        hex: 'Switched back to Simulator mode',
      });
      showToast('Disconnected WebHID device.');
      return;
    }

    if (!webHidNav.hid) {
      showToast('WebHID requires desktop Chrome or Edge. Use Simulator or Root Bridge.');
      addLog({
        direction: 'ERR',
        transport,
        summary: 'WebHID Unavailable',
        hex: 'navigator.hid not exposed in this browser',
      });
      return;
    }

    try {
      const devices = await webHidNav.hid.requestDevice({
        filters: [{ vendorId: 0x31b2 }],
      });
      const dev = devices[0];
      if (!dev) return;
      if (!dev.opened) await dev.open();
      setWebHidDevice(dev);
      setTransport('webhid');
      addLog({
        direction: 'INFO',
        transport: 'webhid',
        summary: 'WebHID Opened',
        hex: `${dev.productName} (${dev.vendorId.toString(16)}:${dev.productId.toString(16)})`,
      });
      showToast(`Connected ${dev.productName || 'USB HID DAC'}`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Connection cancelled';
      addLog({
        direction: 'ERR',
        transport: 'webhid',
        summary: 'WebHID Error',
        hex: msg,
      });
      showToast(msg);
    }
  };

  const handleSendHex = async (reportId: number, bytes: Uint8Array, summary: string) => {
    addLog({
      direction: 'TX',
      transport,
      reportId,
      summary,
      hex: bytesToHex(bytes),
    });

    if (transport === 'webhid' && webHidDevice) {
      try {
        const body = bytes[0] === reportId ? bytes.slice(1) : bytes;
        const payload = new Uint8Array(body.byteLength);
        payload.set(body);
        await webHidDevice.sendReport(reportId, payload);
      } catch (err) {
        addLog({
          direction: 'ERR',
          transport: 'webhid',
          summary: 'TX Failed',
          hex: err instanceof Error ? err.message : 'sendReport error',
        });
      }
      return;
    }

    if (transport === 'bridge') {
      if (window.DarcyAndroid?.isAvailable()) {
        try {
          const rxHex = window.DarcyAndroid.sendPacket(bytesToHex(bytes));
          if (rxHex.startsWith('ERR:')) {
            addLog({
              direction: 'ERR',
              transport: 'bridge',
              summary: 'USB Host Error',
              hex: rxHex.slice(4).trim(),
            });
          } else if (rxHex.trim().length > 0) {
            addLog({
              direction: 'RX',
              transport: 'bridge',
              summary: 'USB EP 0x83 IN',
              hex: rxHex,
            });
          }
        } catch (err) {
          addLog({
            direction: 'ERR',
            transport: 'bridge',
            summary: 'Android Bridge Error',
            hex: err instanceof Error ? err.message : 'sendPacket failed',
          });
        }
        return;
      }

      try {
        const res = await fetch('http://127.0.0.1:8787/tx', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ hex: bytesToHex(bytes) }),
        });
        const data = (await res.json()) as { rx?: string };
        if (data.rx) {
          addLog({
            direction: 'RX',
            transport: 'bridge',
            summary: 'Bridge Reply',
            hex: data.rx,
          });
        }
      } catch {
        addLog({
          direction: 'ERR',
          transport: 'bridge',
          summary: 'Bridge Offline',
          hex: 'Install APK or start darcy_bridge.py on 127.0.0.1:8787',
        });
      }
      return;
    }

    // Simulator echo reply
    const rx = simulateReply(bytes);
    window.setTimeout(() => {
      addLog({
        direction: 'RX',
        transport: 'simulator',
        reportId,
        summary: 'Simulated ACK',
        hex: bytesToHex(rx),
      });
    }, 60);
  };

  const handleSendAllBandsToRam = async () => {
    for (let i = 0; i < bands.length; i++) {
      const frame = buildBandStageFrame(i, bands[i], sampleRate);
      await handleSendHex(0x4b, frame, `Stage Band ${i + 1} (RAM Draft)`);
    }
    showToast(
      transport === 'simulator'
        ? `Staged ${bands.length} draft RAM frames in HID Console (Simulator).`
        : `Sent ${bands.length} frames via ${transport}.`
    );
  };

  const handleSelectPreset = (id: string) => {
    const preset = allPresets.find((p) => p.id === id);
    if (!preset) return;
    setActivePresetId(preset.id);
    setBands(preset.bands.map((b) => ({ ...b })));
    setPreampDb(preset.preampDb);
    setSelectedBandId(preset.bands[0]?.id ?? null);
  };

  const handleUpdateBand = (id: string, patch: Partial<EqBand>) => {
    setBands((prev) => prev.map((b) => (b.id === id ? { ...b, ...patch } : b)));
  };

  const handleAddBand = () => {
    if (bands.length >= 10) return;
    const next = createDefaultBand(bands.length);
    setBands((prev) => [...prev, next]);
    setSelectedBandId(next.id);
  };

  const handleRemoveBand = (id: string) => {
    if (bands.length <= 1) return;
    setBands((prev) => prev.filter((b) => b.id !== id));
    if (selectedBandId === id) {
      setSelectedBandId(bands.find((b) => b.id !== id)?.id ?? null);
    }
  };

  const handleResetFlat = () => {
    setBands((prev) => prev.map((b) => ({ ...b, enabled: true, gain: 0 })));
    setPreampDb(0);
    setBypass(false);
    showToast('Reset all bands to 0.0 dB flat.');
  };

  const handleSavePreset = () => {
    const name = newPresetName.trim();
    if (!name) return;
    const preset: EqPreset = {
      id: `custom-${Date.now()}`,
      name,
      description: `Custom ${bands.length}-band profile saved locally.`,
      preampDb: effectivePreampDb,
      bands: bands.map((b) => ({ ...b })),
    };
    const next = [...customPresets, preset];
    setCustomPresets(next);
    saveCustomPresets(next);
    setActivePresetId(preset.id);
    setNewPresetName('');
    setSaveDialogOpen(false);
    showToast(`Saved preset "${name}".`);
  };

  const handleExportAutoEq = () => {
    const presetName = allPresets.find((p) => p.id === activePresetId)?.name ?? 'DARCY-DAC';
    const content = exportToAutoEqText(presetName, effectivePreampDb, bands);
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${presetName.toLowerCase().replace(/\s+/g, '-')}-peq.txt`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('Exported AutoEQ .txt file.');
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    const parsed = parseAutoEqText(text);
    if (parsed.bands.length === 0) {
      showToast('No valid Equalizer APO filter lines found.');
      return;
    }
    setBands(parsed.bands);
    setPreampDb(parsed.preampDb);
    setAutoPreamp(false);
    setSelectedBandId(parsed.bands[0].id);
    showToast(`Imported ${parsed.bands.length} bands from ${file.name}.`);
    e.target.value = '';
  };

  const activeBand = bands.find((b) => b.id === selectedBandId) ?? bands[0];
  const activeCoeffs = activeBand
    ? computeBiquad(activeBand.type, activeBand.freq, activeBand.gain, activeBand.q, sampleRate)
    : null;

  return (
    <div className="min-h-screen bg-[#090C10] text-[#E6EDF3] flex flex-col">
      {/* Three-zone Top Bar */}
      <header className="border-b border-[#1F2733] bg-[#0B0F15] sticky top-0 z-30">
        <div className="max-w-[1360px] mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-8">
          <a
            href="#equalizer"
            onClick={(e) => {
              e.preventDefault();
              setActiveTab('equalizer');
            }}
            className="text-base font-semibold tracking-tight text-[#E6EDF3] whitespace-nowrap shrink-0"
          >
            DARCY-DAC
          </a>

          <nav className="flex items-center gap-5 sm:gap-7 text-sm overflow-x-auto">
            {(
              [
                ['equalizer', 'Equalizer'],
                ['device', 'Device Info'],
                ['console', 'HID Console'],
                ['bridge', 'Root Bridge'],
              ] as Array<[WorkspaceTab, string]>
            ).map(([id, label]) => (
              <button
                key={id}
                onClick={() => setActiveTab(id)}
                className={`py-4 text-sm font-medium border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  activeTab === id
                    ? 'border-cyan-500 text-[#E6EDF3]'
                    : 'border-transparent text-[#8B949E] hover:text-[#E6EDF3]'
                }`}
              >
                {label}
              </button>
            ))}
          </nav>

          <button
            onClick={handleConnectWebHid}
            className={`hidden sm:inline-flex items-center gap-2 px-4 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              webHidDevice
                ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/40 hover:bg-emerald-500/20'
                : 'bg-cyan-500 text-[#090C10] hover:bg-cyan-400'
            }`}
          >
            <Usb className="w-3.5 h-3.5" />
            {webHidDevice ? 'Disconnect HID' : 'Connect WebHID'}
          </button>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 max-w-[1360px] w-full mx-auto px-4 sm:px-6 py-6 sm:py-8">
        {activeTab === 'equalizer' && (
          <div className="space-y-6">
            {/* Compact Workspace Header & Toolbar */}
            <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
              <div>
                <h1 className="text-2xl font-semibold tracking-tight text-[#E6EDF3]">
                  Parametric Equalizer
                </h1>
                <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[#8B949E] font-mono tabular-nums">
                  <span>{deviceInfo.productName}</span>
                  <span aria-hidden="true">·</span>
                  <span>{deviceInfo.usbid}</span>
                  <span aria-hidden="true">·</span>
                  <span>{deviceInfo.hidrawPath}</span>
                  <span aria-hidden="true">·</span>
                  <span>{(sampleRate / 1000).toFixed(sampleRate % 1000 === 0 ? 0 : 1)} kHz</span>
                </div>
              </div>

              {/* Transport & Actions */}
              <div className="flex flex-wrap items-center gap-2">
                <div className="flex items-center gap-0.5 p-0.5 rounded-md bg-[#10141B] border border-[#1F2733]">
                  {(
                    [
                      ['simulator', 'Sim'],
                      ['webhid', 'WebHID'],
                      ['bridge', 'Bridge'],
                    ] as Array<[TransportMode, string]>
                  ).map(([mode, label]) => (
                    <button
                      key={mode}
                      onClick={() => setTransport(mode)}
                      className={`px-2.5 py-1 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                        transport === mode
                          ? 'bg-[#1F2733] text-[#E6EDF3]'
                          : 'text-[#8B949E] hover:text-[#E6EDF3]'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                <button
                  onClick={handleToggleAudition}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border transition-colors cursor-pointer whitespace-nowrap ${
                    auditioning
                      ? 'border-cyan-500/60 bg-cyan-500/15 text-cyan-300'
                      : 'border-[#1F2733] bg-[#10141B] text-[#E6EDF3] hover:border-[#334155]'
                  }`}
                >
                  {auditioning ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
                  {auditioning ? 'Stop Noise' : 'Audition'}
                </button>

                <button
                  onClick={() => setBypass((v) => !v)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md border transition-colors cursor-pointer whitespace-nowrap ${
                    bypass
                      ? 'border-amber-500/60 bg-amber-500/15 text-amber-300'
                      : 'border-[#1F2733] bg-[#10141B] text-[#8B949E] hover:text-[#E6EDF3]'
                  }`}
                >
                  {bypass ? 'Bypassed' : 'Bypass'}
                </button>

                <button
                  onClick={handleSendAllBandsToRam}
                  className="inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-semibold rounded-md bg-cyan-500 text-[#090C10] hover:bg-cyan-400 transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Send className="w-3.5 h-3.5" />
                  Send to RAM
                </button>
              </div>
            </div>

            {/* Preset & Headroom Control Bar */}
            <div className="flex flex-wrap items-center justify-between gap-4 py-3 px-4 rounded-md bg-[#10141B] border border-[#1F2733]">
              <div className="flex flex-wrap items-center gap-3">
                <label className="flex items-center gap-2 text-xs text-[#8B949E]">
                  <span>Preset</span>
                  <select
                    value={activePresetId}
                    onChange={(e) => handleSelectPreset(e.target.value)}
                    className="px-2.5 py-1.5 rounded bg-[#090C10] border border-[#232C3B] text-xs text-[#E6EDF3] focus:outline-none focus:border-cyan-500"
                  >
                    {allPresets.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="flex items-center gap-2 text-xs text-[#8B949E]">
                  <span>Rate</span>
                  <select
                    value={sampleRate}
                    onChange={(e) => setSampleRate(Number(e.target.value))}
                    className="px-2 py-1.5 rounded bg-[#090C10] border border-[#232C3B] font-mono text-xs tabular-nums text-[#E6EDF3] focus:outline-none focus:border-cyan-500"
                  >
                    <option value={44100}>44.1 kHz</option>
                    <option value={48000}>48 kHz</option>
                    <option value={88200}>88.2 kHz</option>
                    <option value={96000}>96 kHz</option>
                  </select>
                </label>

                <div className="flex items-center gap-2 text-xs font-mono tabular-nums">
                  <span className="text-[#8B949E] font-sans">Preamp</span>
                  <span className={netPeakDb > 0.1 ? 'text-amber-400' : 'text-[#E6EDF3]'}>
                    {effectivePreampDb.toFixed(1)} dB
                  </span>
                  <button
                    onClick={() => setAutoPreamp((v) => !v)}
                    className={`px-2 py-0.5 rounded text-[11px] font-sans border transition-colors cursor-pointer ${
                      autoPreamp
                        ? 'border-cyan-500/50 text-cyan-300 bg-cyan-500/10'
                        : 'border-[#232C3B] text-[#8B949E] hover:text-[#E6EDF3]'
                    }`}
                  >
                    Auto
                  </button>
                </div>

                {!autoPreamp && (
                  <input
                    type="range"
                    min={-15}
                    max={6}
                    step={0.1}
                    value={preampDb}
                    onChange={(e) => setPreampDb(Number(e.target.value))}
                    className="dac-slider w-24"
                    aria-label="Preamp gain dB"
                  />
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  onClick={() => setShowIndividual((v) => !v)}
                  className={`px-2.5 py-1.5 text-xs rounded border transition-colors cursor-pointer whitespace-nowrap ${
                    showIndividual
                      ? 'border-[#334155] text-[#E6EDF3] bg-[#141A23]'
                      : 'border-[#1F2733] text-[#8B949E]'
                  }`}
                >
                  Band Curves
                </button>
                <button
                  onClick={() => setSaveDialogOpen((v) => !v)}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs rounded border border-[#1F2733] text-[#E6EDF3] hover:border-[#334155] transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Save className="w-3.5 h-3.5" />
                  Save
                </button>
                <button
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs rounded border border-[#1F2733] text-[#E6EDF3] hover:border-[#334155] transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Upload className="w-3.5 h-3.5" />
                  Import
                </button>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".txt"
                  className="hidden"
                  onChange={handleImportFile}
                />
                <button
                  onClick={handleExportAutoEq}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs rounded border border-[#1F2733] text-[#E6EDF3] hover:border-[#334155] transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Download className="w-3.5 h-3.5" />
                  Export
                </button>
                <button
                  onClick={handleResetFlat}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs rounded border border-[#1F2733] text-[#8B949E] hover:text-[#E6EDF3] transition-colors cursor-pointer whitespace-nowrap"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Flat
                </button>
              </div>
            </div>

            {/* Inline Save Preset Drawer */}
            {saveDialogOpen && (
              <div className="flex flex-wrap items-center gap-2 p-3 rounded-md bg-[#10141B] border border-[#2B3648]">
                <input
                  type="text"
                  placeholder="Preset name (e.g. KZ Castor Bass)"
                  value={newPresetName}
                  onChange={(e) => setNewPresetName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') handleSavePreset();
                  }}
                  className="flex-1 min-w-[200px] px-3 py-1.5 rounded bg-[#090C10] border border-[#232C3B] text-xs text-[#E6EDF3] focus:outline-none focus:border-cyan-500"
                />
                <button
                  onClick={handleSavePreset}
                  className="px-4 py-1.5 rounded bg-cyan-500 text-[#090C10] text-xs font-semibold hover:bg-cyan-400 cursor-pointer"
                >
                  Save Preset
                </button>
                <button
                  onClick={() => setSaveDialogOpen(false)}
                  className="px-3 py-1.5 rounded border border-[#232C3B] text-xs text-[#8B949E] hover:text-[#E6EDF3] cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            )}

            {/* Dominant Viewport Anchor: Frequency Response Graph */}
            <FreqResponseChart
              bands={bands}
              selectedBandId={selectedBandId}
              onSelectBand={setSelectedBandId}
              onUpdateBand={handleUpdateBand}
              sampleRate={sampleRate}
              preampDb={effectivePreampDb}
              bypass={bypass}
              showIndividual={showIndividual}
            />

            {/* Headroom warning if manual preamp clips */}
            {netPeakDb > 0.1 && !bypass && (
              <div className="text-xs text-amber-400 font-mono tabular-nums">
                Peak headroom +{netPeakDb.toFixed(1)} dB may clip digital output. Enable Auto Preamp or lower gain.
              </div>
            )}

            {/* Band Table */}
            <section className="space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold text-[#E6EDF3]">
                  EQ Bands ({bands.length}/10)
                </h2>
                <div className="flex items-center gap-3">
                  <button
                    onClick={() => setShowCoeffs((v) => !v)}
                    className="text-xs text-[#8B949E] hover:text-cyan-400 transition-colors cursor-pointer"
                  >
                    {showCoeffs ? 'Hide Biquad Coefficients' : 'Inspect Biquad Coefficients'}
                  </button>
                  <button
                    onClick={handleAddBand}
                    disabled={bands.length >= 10}
                    className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded-md border border-[#1F2733] bg-[#10141B] text-[#E6EDF3] hover:border-cyan-500/60 disabled:opacity-40 cursor-pointer whitespace-nowrap"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Add Band
                  </button>
                </div>
              </div>

              <div className="border border-[#1F2733] rounded-md overflow-x-auto bg-[#0D1117]">
                <table className="w-full text-left text-xs min-w-[780px]">
                  <thead className="bg-[#10141B] border-b border-[#1F2733] text-[#8B949E]">
                    <tr>
                      <th className="py-2.5 px-3 font-medium w-16">Band</th>
                      <th className="py-2.5 px-3 font-medium w-28">Type</th>
                      <th className="py-2.5 px-3 font-medium">Frequency</th>
                      <th className="py-2.5 px-3 font-medium">Gain (dB)</th>
                      <th className="py-2.5 px-3 font-medium">Q Factor</th>
                      <th className="py-2.5 px-3 font-medium text-right w-14">Del</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#1A222E]">
                    {bands.map((band, idx) => {
                      const isSelected = band.id === selectedBandId;
                      const isPass = band.type === 'lowpass' || band.type === 'highpass';
                      return (
                        <tr
                          key={band.id}
                          onClick={() => setSelectedBandId(band.id)}
                          className={`transition-colors ${
                            isSelected ? 'bg-[#141C27]' : 'hover:bg-[#10161F]'
                          } ${band.enabled ? '' : 'opacity-50'}`}
                        >
                          <td className="py-2.5 px-3">
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                handleUpdateBand(band.id, { enabled: !band.enabled });
                              }}
                              className={`w-9 py-1 rounded font-mono text-[11px] font-semibold border cursor-pointer transition-colors ${
                                band.enabled
                                  ? 'border-cyan-500/50 bg-cyan-500/15 text-cyan-300'
                                  : 'border-[#232C3B] bg-[#090C10] text-[#6E7681]'
                              }`}
                              title="Toggle band"
                            >
                              {idx + 1}
                            </button>
                          </td>
                          <td className="py-2.5 px-3">
                            <select
                              value={band.type}
                              onChange={(e) =>
                                handleUpdateBand(band.id, { type: e.target.value as FilterType })
                              }
                              className="w-full px-2 py-1 rounded bg-[#090C10] border border-[#232C3B] text-xs text-[#E6EDF3] focus:outline-none focus:border-cyan-500"
                            >
                              {FILTER_TYPES.map((ft) => (
                                <option key={ft.value} value={ft.value}>
                                  {ft.label}
                                </option>
                              ))}
                            </select>
                          </td>
                          <td className="py-2.5 px-3">
                            <div className="flex items-center gap-3">
                              <input
                                type="range"
                                min={0}
                                max={1000}
                                value={Math.round(
                                  ((Math.log10(band.freq) - Math.log10(20)) /
                                    (Math.log10(20000) - Math.log10(20))) *
                                    1000
                                )}
                                onChange={(e) => {
                                  const t = Number(e.target.value) / 1000;
                                  const freq = Math.round(
                                    Math.pow(10, Math.log10(20) + t * (Math.log10(20000) - Math.log10(20)))
                                  );
                                  handleUpdateBand(band.id, { freq });
                                }}
                                className="dac-slider flex-1"
                              />
                              <input
                                type="number"
                                min={20}
                                max={20000}
                                value={Math.round(band.freq)}
                                onChange={(e) =>
                                  handleUpdateBand(band.id, {
                                    freq: Math.max(20, Math.min(20000, Number(e.target.value) || 20)),
                                  })
                                }
                                className="w-[74px] px-2 py-1 rounded bg-[#090C10] border border-[#232C3B] font-mono text-xs tabular-nums text-right text-[#E6EDF3]"
                              />
                            </div>
                          </td>
                          <td className="py-2.5 px-3">
                            <div className="flex items-center gap-3">
                              <input
                                type="range"
                                min={-18}
                                max={18}
                                step={0.1}
                                disabled={isPass}
                                value={band.gain}
                                onChange={(e) =>
                                  handleUpdateBand(band.id, { gain: Number(e.target.value) })
                                }
                                className="dac-slider flex-1"
                              />
                              <input
                                type="number"
                                min={-18}
                                max={18}
                                step={0.1}
                                disabled={isPass}
                                value={isPass ? 0 : band.gain}
                                onChange={(e) =>
                                  handleUpdateBand(band.id, {
                                    gain: Math.max(-18, Math.min(18, Number(e.target.value) || 0)),
                                  })
                                }
                                className="w-[64px] px-2 py-1 rounded bg-[#090C10] border border-[#232C3B] font-mono text-xs tabular-nums text-right text-[#E6EDF3] disabled:opacity-40"
                              />
                            </div>
                          </td>
                          <td className="py-2.5 px-3">
                            <div className="flex items-center gap-3">
                              <input
                                type="range"
                                min={0.1}
                                max={12}
                                step={0.05}
                                value={band.q}
                                onChange={(e) =>
                                  handleUpdateBand(band.id, { q: Number(e.target.value) })
                                }
                                className="dac-slider flex-1"
                              />
                              <input
                                type="number"
                                min={0.1}
                                max={12}
                                step={0.05}
                                value={band.q}
                                onChange={(e) =>
                                  handleUpdateBand(band.id, {
                                    q: Math.max(0.1, Math.min(12, Number(e.target.value) || 0.71)),
                                  })
                                }
                                className="w-[60px] px-2 py-1 rounded bg-[#090C10] border border-[#232C3B] font-mono text-xs tabular-nums text-right text-[#E6EDF3]"
                              />
                            </div>
                          </td>
                          <td className="py-2.5 px-3 text-right">
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                handleRemoveBand(band.id);
                              }}
                              disabled={bands.length <= 1}
                              className="p-1.5 text-[#6E7681] hover:text-rose-400 disabled:opacity-30 cursor-pointer"
                              title="Remove band"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </section>

            {/* Biquad Coefficient Inspector */}
            {showCoeffs && activeBand && activeCoeffs && (
              <section className="p-4 rounded-md bg-[#10141B] border border-[#1F2733] space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-xs font-semibold text-[#E6EDF3]">
                    Biquad Coefficients — Band {bands.indexOf(activeBand) + 1} ({formatFreq(activeBand.freq)}, Fs = {sampleRate} Hz)
                  </h3>
                  <span className="text-[11px] font-mono text-[#8B949E]">
                    Normalized float · Signed Q4.28 hex
                  </span>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 font-mono tabular-nums text-xs">
                  {(['b0', 'b1', 'b2', 'a1', 'a2'] as const).map((key) => (
                    <div key={key} className="p-2.5 rounded bg-[#090C10] border border-[#1A222E]">
                      <div className="text-[10px] text-[#6E7681] uppercase">{key}</div>
                      <div className="mt-0.5 text-[#E6EDF3]">{activeCoeffs[key].toFixed(7)}</div>
                      <div className="mt-0.5 text-[10px] text-cyan-400">
                        {coeffToFixedHex(activeCoeffs[key], 28)}
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            )}
          </div>
        )}

        {activeTab === 'device' && (
          <DeviceInfoView
            deviceInfo={deviceInfo}
            onUpdateDeviceInfo={setDeviceInfo}
            webHidDevice={webHidDevice}
            onConnectWebHid={handleConnectWebHid}
            webHidSupported={webHidSupported}
          />
        )}

        {activeTab === 'console' && (
          <HidConsoleView
            logs={logs}
            transport={transport}
            bands={bands}
            sampleRate={sampleRate}
            onSendHex={handleSendHex}
            onClearLogs={() => setLogs([])}
          />
        )}

        {activeTab === 'bridge' && (
          <RootBridgeView
            deviceInfo={deviceInfo}
            bands={bands}
            sampleRate={sampleRate}
          />
        )}
      </main>

      {/* Quiet Footer */}
      <footer className="border-t border-[#1F2733] mt-8">
        <div className="max-w-[1360px] mx-auto px-4 sm:px-6 py-4 flex flex-wrap items-center justify-between gap-4 text-xs text-[#6E7681]">
          <div className="flex items-center gap-2">
            <Headphones className="w-3.5 h-3.5" />
            <span>DARCY-DAC · MIT License</span>
          </div>
          <span>Verify report_descriptor before writing to dongle flash memory.</span>
        </div>
      </footer>

      {/* Toast Notification */}
      {toast && (
        <div
          role="status"
          className="fixed bottom-5 right-5 z-50 px-4 py-2.5 rounded-md bg-[#141A23] border border-cyan-500/50 text-xs text-[#E6EDF3] shadow-lg"
        >
          {toast}
        </div>
      )}
    </div>
  );
}

export default App;
