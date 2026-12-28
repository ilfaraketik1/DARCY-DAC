import React, { useState } from 'react';
import { Send, Trash2, Copy, Check } from 'lucide-react';
import type { EqBand, HidLogEntry, TransportMode } from '../types';
import {
  buildBandStageFrame,
  bytesToHex,
  PACKET_TEMPLATES,
  parseHexString,
} from '../lib/protocol';

interface HidConsoleViewProps {
  logs: HidLogEntry[];
  transport: TransportMode;
  bands: EqBand[];
  sampleRate: number;
  onSendHex: (reportId: number, bytes: Uint8Array, summary: string) => void;
  onClearLogs: () => void;
}

export const HidConsoleView: React.FC<HidConsoleViewProps> = ({
  logs,
  transport,
  bands,
  sampleRate,
  onSendHex,
  onClearLogs,
}) => {
  const [reportIdHex, setReportIdHex] = useState('4B');
  const [hexInput, setHexInput] = useState(PACKET_TEMPLATES[0].hex);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [filterDir, setFilterDir] = useState<'ALL' | 'TX' | 'RX' | 'ERR'>('ALL');

  const handleSend = () => {
    const rid = parseInt(reportIdHex, 16);
    const bytes = parseHexString(hexInput);
    if (bytes.length === 0) return;
    onSendHex(Number.isNaN(rid) ? 0x4b : rid & 0xff, bytes, 'Manual HID Frame');
  };

  const handleStageBand = (idx: number) => {
    const band = bands[idx];
    if (!band) return;
    const frame = buildBandStageFrame(idx, band, sampleRate, parseInt(reportIdHex, 16) || 0x4b);
    setHexInput(bytesToHex(frame));
  };

  const copyText = (id: string, text: string) => {
    void navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 1500);
  };

  const visibleLogs = logs.filter((l) => filterDir === 'ALL' || l.direction === filterDir);

  return (
    <div className="space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-[#1F2733] pb-5">
        <div>
          <h2 className="text-xl font-semibold tracking-tight text-[#E6EDF3]">
            HID Protocol Debugger
          </h2>
          <p className="mt-1 text-sm text-[#8B949E]">
            Test read-only probes first. Confirm the real KTMicro 31b2:0313 report descriptor before sending write or flash commands.
          </p>
        </div>
        <div className="text-xs font-mono text-[#8B949E]">
          Transport: <span className="text-cyan-400 uppercase">{transport}</span>
        </div>
      </div>

      {/* Packet Composer */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
        <div className="lg:col-span-2 space-y-4">
          <div className="flex flex-wrap items-end gap-3">
            <label className="w-24">
              <span className="block text-xs text-[#8B949E] mb-1.5">Report ID</span>
              <input
                type="text"
                value={reportIdHex}
                onChange={(e) => setReportIdHex(e.target.value.replace(/[^0-9a-fA-F]/g, '').slice(0, 2))}
                className="w-full px-3 py-2 rounded-md bg-[#0D1117] border border-[#1F2733] font-mono text-xs uppercase text-[#E6EDF3] focus:outline-none focus:border-cyan-500"
              />
            </label>
            <label className="flex-1 min-w-[240px]">
              <span className="block text-xs text-[#8B949E] mb-1.5">Payload Hex (space-separated bytes)</span>
              <input
                type="text"
                value={hexInput}
                onChange={(e) => setHexInput(e.target.value)}
                className="w-full px-3 py-2 rounded-md bg-[#0D1117] border border-[#1F2733] font-mono text-xs text-[#E6EDF3] focus:outline-none focus:border-cyan-500"
                spellCheck={false}
              />
            </label>
            <button
              onClick={handleSend}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-md bg-cyan-500 text-[#090C10] text-xs font-semibold hover:bg-cyan-400 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Send className="w-3.5 h-3.5" />
              Send Frame
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs text-[#8B949E]">
            <span>Load draft band frame:</span>
            {bands.slice(0, 5).map((b, idx) => (
              <button
                key={b.id}
                onClick={() => handleStageBand(idx)}
                className="px-2.5 py-1 rounded border border-[#1F2733] bg-[#10141B] text-[#E6EDF3] font-mono hover:border-cyan-500/60 transition-colors cursor-pointer whitespace-nowrap"
              >
                B{idx + 1} · {Math.round(b.freq)}Hz
              </button>
            ))}
          </div>
        </div>

        {/* Templates */}
        <div className="space-y-2.5">
          <div className="text-xs font-medium text-[#8B949E]">Probe Templates</div>
          <div className="space-y-2">
            {PACKET_TEMPLATES.map((tpl) => (
              <button
                key={tpl.id}
                onClick={() => {
                  setReportIdHex(tpl.reportId.toString(16).toUpperCase().padStart(2, '0'));
                  setHexInput(tpl.hex);
                }}
                className="w-full text-left p-2.5 rounded-md border border-[#1F2733] bg-[#10141B] hover:border-[#334155] transition-colors cursor-pointer"
              >
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-medium text-[#E6EDF3]">{tpl.label}</span>
                  <span className={tpl.safe ? 'font-mono text-[11px] text-emerald-400' : 'font-mono text-[11px] text-amber-400'}>
                    {tpl.safe ? 'Read' : 'Draft'}
                  </span>
                </div>
                <div className="mt-1 font-mono text-[11px] text-[#8B949E] truncate">{tpl.hex}</div>
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Log Stream */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-1 p-1 rounded-md bg-[#10141B] border border-[#1F2733]">
            {(['ALL', 'TX', 'RX', 'ERR'] as const).map((dir) => (
              <button
                key={dir}
                onClick={() => setFilterDir(dir)}
                className={`px-3 py-1 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                  filterDir === dir
                    ? 'bg-[#1F2733] text-[#E6EDF3]'
                    : 'text-[#8B949E] hover:text-[#E6EDF3]'
                }`}
              >
                {dir}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={() =>
                copyText(
                  'all',
                  logs.map((l) => `[${l.timestamp}] ${l.direction} ${l.summary}: ${l.hex}`).join('\n')
                )
              }
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs rounded-md border border-[#1F2733] text-[#8B949E] hover:text-[#E6EDF3] transition-colors cursor-pointer whitespace-nowrap"
            >
              {copiedId === 'all' ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
              Copy Log
            </button>
            <button
              onClick={onClearLogs}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs rounded-md border border-[#1F2733] text-[#8B949E] hover:text-rose-400 transition-colors cursor-pointer whitespace-nowrap"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Clear
            </button>
          </div>
        </div>

        <div className="border border-[#1F2733] rounded-md overflow-hidden bg-[#0D1117]">
          {visibleLogs.length === 0 ? (
            <div className="py-10 text-center text-xs text-[#8B949E]">
              No HID frames logged yet. Send a probe template above or click Send to RAM in the Equalizer tab.
            </div>
          ) : (
            <div className="max-h-[380px] overflow-y-auto divide-y divide-[#1A222E]">
              {visibleLogs.map((entry) => (
                <div
                  key={entry.id}
                  className="grid grid-cols-12 gap-2 items-center px-3 py-2 text-xs font-mono hover:bg-[#141A23]/50"
                >
                  <span className="col-span-2 sm:col-span-1 text-[#6E7681] tabular-nums">
                    {entry.timestamp}
                  </span>
                  <span
                    className={`col-span-2 sm:col-span-1 font-semibold ${
                      entry.direction === 'TX'
                        ? 'text-cyan-400'
                        : entry.direction === 'RX'
                          ? 'text-emerald-400'
                          : entry.direction === 'ERR'
                            ? 'text-rose-400'
                            : 'text-[#8B949E]'
                    }`}
                  >
                    {entry.direction}
                  </span>
                  <span className="col-span-8 sm:col-span-3 text-[#E6EDF3] font-sans truncate">
                    {entry.summary}
                  </span>
                  <span className="col-span-11 sm:col-span-6 text-[#8B949E] break-all">
                    {entry.hex}
                  </span>
                  <div className="col-span-1 flex justify-end">
                    <button
                      onClick={() => copyText(entry.id, entry.hex)}
                      title="Copy hex"
                      className="p-1 text-[#6E7681] hover:text-[#E6EDF3] cursor-pointer"
                    >
                      {copiedId === entry.id ? (
                        <Check className="w-3.5 h-3.5 text-emerald-400" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
