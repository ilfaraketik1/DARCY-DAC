import React, { useState } from 'react';
import { Usb, RefreshCw } from 'lucide-react';
import type { ParsedDeviceInfo, WebHidDevice } from '../types';
import { DEFAULT_ALSA_DUMP, parseAlsaDump } from '../lib/alsaParser';

interface DeviceInfoViewProps {
  deviceInfo: ParsedDeviceInfo;
  onUpdateDeviceInfo: (info: ParsedDeviceInfo) => void;
  webHidDevice: WebHidDevice | null;
  onConnectWebHid: () => void;
  webHidSupported: boolean;
}

export const DeviceInfoView: React.FC<DeviceInfoViewProps> = ({
  deviceInfo,
  onUpdateDeviceInfo,
  webHidDevice,
  onConnectWebHid,
  webHidSupported,
}) => {
  const [rawText, setRawText] = useState(DEFAULT_ALSA_DUMP);
  const [parseMessage, setParseMessage] = useState<string | null>(null);

  const handleParse = () => {
    const parsed = parseAlsaDump(rawText);
    onUpdateDeviceInfo(parsed);
    setParseMessage(`Parsed ${parsed.usbid} (${parsed.productName}) · ${parsed.playbackAltsets.length} playback altsets.`);
  };

  const handleReset = () => {
    setRawText(DEFAULT_ALSA_DUMP);
    onUpdateDeviceInfo(parseAlsaDump(DEFAULT_ALSA_DUMP));
    setParseMessage('Restored KZ Acoustics C04 profile.');
  };

  return (
    <div className="space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-[#1F2733] pb-5">
        <div>
          <h2 className="text-xl font-semibold tracking-tight text-[#E6EDF3]">
            USB Audio & HID Descriptor Profile
          </h2>
          <p className="mt-1 text-sm text-[#8B949E]">
            Decoded from your raw USB descriptor for KTMicro KZ Acoustics C04 (USB 2.0 · bcdDevice 0003 · 98 mA).
          </p>
        </div>
        <button
          onClick={onConnectWebHid}
          className="inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-medium rounded-md border border-[#2B3648] bg-[#141A23] text-[#E6EDF3] hover:border-cyan-500/60 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Usb className="w-3.5 h-3.5" />
          {webHidDevice ? 'Switch WebHID Device' : 'Probe via WebHID'}
        </button>
      </div>

      {/* Primary descriptor grid */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-x-6 gap-y-5 py-2 border-b border-[#1F2733] pb-6">
        <div>
          <div className="text-xs text-[#8B949E]">Device Name</div>
          <div className="mt-1 text-sm font-medium text-[#E6EDF3]">{deviceInfo.productName}</div>
        </div>
        <div>
          <div className="text-xs text-[#8B949E]">USB VID:PID / bcdDevice</div>
          <div className="mt-1 text-sm font-mono tabular-nums text-cyan-400">
            {deviceInfo.usbid} / 0003
          </div>
        </div>
        <div>
          <div className="text-xs text-[#8B949E]">HID Endpoints (If3 · HID 1.11)</div>
          <div className="mt-1 text-sm font-mono tabular-nums text-[#E6EDF3]">
            EP 0x03 OUT / 0x83 IN · 16 B
          </div>
        </div>
        <div>
          <div className="text-xs text-[#8B949E]">Report Desc / Active Stream</div>
          <div className="mt-1 text-sm font-mono tabular-nums text-[#E6EDF3]">
            70 B (0x46)
            {deviceInfo.playbackFreqHz ? ` · ${(deviceInfo.playbackFreqHz / 1000).toFixed(0)} kHz` : ''}
          </div>
        </div>
      </div>

      {/* Live WebHID readout when attached */}
      {webHidDevice ? (
        <section className="bg-[#10141B] border border-[#1F2733] rounded-md p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-[#E6EDF3]">Live WebHID Handle</h3>
            <span className="text-xs font-mono text-emerald-400">Connected</span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs font-mono tabular-nums text-[#8B949E]">
            <div>
              Product: <span className="text-[#E6EDF3]">{webHidDevice.productName || 'Unnamed HID'}</span>
            </div>
            <div>
              VID:PID:{' '}
              <span className="text-[#E6EDF3]">
                {webHidDevice.vendorId.toString(16).padStart(4, '0')}:
                {webHidDevice.productId.toString(16).padStart(4, '0')}
              </span>
            </div>
            <div>
              Collections: <span className="text-[#E6EDF3]">{webHidDevice.collections.length}</span>
            </div>
          </div>
        </section>
      ) : (
        <div className="text-xs text-[#8B949E]">
          {webHidSupported
            ? 'WebHID is available in this browser. Connect on desktop Chrome or Edge to inspect live report collections without root.'
            : 'WebHID is not exposed in this browser context. Use the Root Bridge tab to inspect /dev/hidraw0 on Android.'}
        </div>
      )}

      {/* Playback & Capture Altset tables */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
        <div>
          <h3 className="text-sm font-semibold text-[#E6EDF3] mb-3">
            Playback Formats ({deviceInfo.playbackAltsets.length})
          </h3>
          <div className="overflow-x-auto border border-[#1F2733] rounded-md">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#10141B] text-[#8B949E] border-b border-[#1F2733]">
                <tr>
                  <th className="py-2.5 px-3 font-medium">Altset</th>
                  <th className="py-2.5 px-3 font-medium">Format</th>
                  <th className="py-2.5 px-3 font-medium">Ch / Map</th>
                  <th className="py-2.5 px-3 font-medium text-right">Rates (Hz)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1A222E] font-mono tabular-nums">
                {deviceInfo.playbackAltsets.map((a) => (
                  <tr key={`pb-${a.interfaceNum}-${a.altsetNum}`} className="hover:bg-[#141A23]/60">
                    <td className="py-2.5 px-3 text-[#E6EDF3]">
                      If{a.interfaceNum}.{a.altsetNum}
                    </td>
                    <td className="py-2.5 px-3 text-cyan-400">
                      {a.format} ({a.bits}b)
                    </td>
                    <td className="py-2.5 px-3 text-[#8B949E]">
                      {a.channels} · {a.channelMap}
                    </td>
                    <td className="py-2.5 px-3 text-right text-[#E6EDF3]">
                      {a.rates.join(', ')}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div>
          <h3 className="text-sm font-semibold text-[#E6EDF3] mb-3">
            Capture Formats ({deviceInfo.captureAltsets.length})
          </h3>
          <div className="overflow-x-auto border border-[#1F2733] rounded-md">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#10141B] text-[#8B949E] border-b border-[#1F2733]">
                <tr>
                  <th className="py-2.5 px-3 font-medium">Altset</th>
                  <th className="py-2.5 px-3 font-medium">Format</th>
                  <th className="py-2.5 px-3 font-medium">Ch / Map</th>
                  <th className="py-2.5 px-3 font-medium text-right">Rates (Hz)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1A222E] font-mono tabular-nums">
                {deviceInfo.captureAltsets.map((a) => (
                  <tr key={`cp-${a.interfaceNum}-${a.altsetNum}`} className="hover:bg-[#141A23]/60">
                    <td className="py-2.5 px-3 text-[#E6EDF3]">
                      If{a.interfaceNum}.{a.altsetNum}
                    </td>
                    <td className="py-2.5 px-3 text-cyan-400">
                      {a.format} ({a.bits}b)
                    </td>
                    <td className="py-2.5 px-3 text-[#8B949E]">
                      {a.channels} · {a.channelMap}
                    </td>
                    <td className="py-2.5 px-3 text-right text-[#E6EDF3]">
                      {a.rates.join(', ')}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Paste-to-parse ALSA stream0 */}
      <div className="border-t border-[#1F2733] pt-6 space-y-3">
        <div className="flex items-center justify-between gap-4">
          <div>
            <h3 className="text-sm font-semibold text-[#E6EDF3]">Parse ALSA Output</h3>
            <p className="text-xs text-[#8B949E]">
              Paste output from <span className="font-mono">cat /proc/asound/card1/usbid; cat /proc/asound/card1/stream0</span> to inspect another dongle.
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              onClick={handleReset}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-[#2B3648] text-[#8B949E] hover:text-[#E6EDF3] transition-colors whitespace-nowrap cursor-pointer"
            >
              <RefreshCw className="w-3 h-3" />
              Reset
            </button>
            <button
              onClick={handleParse}
              className="px-4 py-1.5 text-xs font-medium rounded-md bg-cyan-500 text-[#090C10] hover:bg-cyan-400 transition-colors whitespace-nowrap cursor-pointer"
            >
              Parse Dump
            </button>
          </div>
        </div>
        <textarea
          value={rawText}
          onChange={(e) => setRawText(e.target.value)}
          rows={7}
          className="w-full rounded-md bg-[#0D1117] border border-[#1F2733] p-3 font-mono text-xs text-[#E6EDF3] focus:outline-none focus:border-cyan-500"
          spellCheck={false}
        />
        {parseMessage && <p className="text-xs font-mono text-cyan-400">{parseMessage}</p>}
      </div>
    </div>
  );
};
