import React, { useState } from 'react';
import { Copy, Check } from 'lucide-react';
import type { EqBand, ParsedDeviceInfo } from '../types';
import { buildBandStageFrame, bytesToHex } from '../lib/protocol';

interface RootBridgeViewProps {
  deviceInfo: ParsedDeviceInfo;
  bands: EqBand[];
  sampleRate: number;
}

function CodeBlock({
  id,
  title,
  note,
  code,
  copiedId,
  onCopy,
}: {
  id: string;
  title: string;
  note: string;
  code: string;
  copiedId: string | null;
  onCopy: (id: string, text: string) => void;
}) {
  return (
    <section className="space-y-2.5">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h3 className="text-sm font-semibold text-[#E6EDF3]">{title}</h3>
          <p className="text-xs text-[#8B949E] mt-0.5">{note}</p>
        </div>
        <button
          onClick={() => onCopy(id, code)}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs rounded-md border border-[#1F2733] bg-[#10141B] text-[#E6EDF3] hover:border-cyan-500/60 transition-colors shrink-0 whitespace-nowrap cursor-pointer"
        >
          {copiedId === id ? (
            <>
              <Check className="w-3.5 h-3.5 text-emerald-400" />
              Copied
            </>
          ) : (
            <>
              <Copy className="w-3.5 h-3.5" />
              Copy
            </>
          )}
        </button>
      </div>
      <pre className="p-4 rounded-md bg-[#0D1117] border border-[#1F2733] font-mono text-xs text-[#E6EDF3] overflow-x-auto leading-relaxed">
        <code>{code}</code>
      </pre>
    </section>
  );
}

export const RootBridgeView: React.FC<RootBridgeViewProps> = ({
  deviceInfo,
  bands,
  sampleRate,
}) => {
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [bridgeUrl, setBridgeUrl] = useState('http://127.0.0.1:8787');

  const handleCopy = (id: string, text: string) => {
    void navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 1500);
  };

  const rdescCmd = `# Check /dev/bus/usb node & current driver bound to Interface 3 (HID)
su -c 'cat /sys/bus/usb/devices/2-1/busnum /sys/bus/usb/devices/2-1/devnum; readlink /sys/bus/usb/devices/2-1:1.3/driver'

# List usbfs device nodes
su -c 'ls -l /dev/bus/usb/*/*'`;

  const band0Hex = bands[0] ? bytesToHex(buildBandStageFrame(0, bands[0], sampleRate)) : '4B 01 00 00 00 00 00 4A';

  const usbfsDumpCmd = `su -c 'python3 - << "EOF"
import ctypes, fcntl, os
bus = open("/sys/bus/usb/devices/2-1/busnum").read().strip().zfill(3)
dev = open("/sys/bus/usb/devices/2-1/devnum").read().strip().zfill(3)
path = f"/dev/bus/usb/{bus}/{dev}"

class Ctrl(ctypes.Structure):
    _fields_ = [
        ("bRequestType", ctypes.c_uint8),
        ("bRequest", ctypes.c_uint8),
        ("wValue", ctypes.c_uint16),
        ("wIndex", ctypes.c_uint16),
        ("wLength", ctypes.c_uint16),
        ("timeout", ctypes.c_uint32),
        ("data", ctypes.c_void_p),
    ]

# GET_DESCRIPTOR (0x06), Report Descriptor (0x2200), Interface 3, Length 70 (0x46)
buf = (ctypes.c_uint8 * 70)()
ctrl = Ctrl(0x81, 0x06, 0x2200, 3, 70, 1000, ctypes.addressof(buf))
USBDEVFS_CONTROL = 0xC0000000 | (ctypes.sizeof(Ctrl) << 16) | (ord("U") << 8) | 0

fd = os.open(path, os.O_RDWR)
try:
    n = fcntl.ioctl(fd, USBDEVFS_CONTROL, ctrl)
    data = bytes(buf[:70])
    print("PATH:", path)
    print("RDESC:", " ".join(f"{b:02X}" for b in data))
finally:
    os.close(fd)
EOF'

# Current Band 1 draft frame (max 16 bytes per packet on EP 0x03 OUT!)
# ${band0Hex}`;

  const pythonBridge = `#!/usr/bin/env python3
# Minimal Termux root bridge for DARCY-DAC (${deviceInfo.usbid} -> ${deviceInfo.hidrawPath})
# Note: ${deviceInfo.usbid} Interface 3 uses EP 0x03 OUT / EP 0x83 IN (16-byte Interrupt)
# Run with: su -c 'python3 darcy_bridge.py'
import json, os, select
from http.server import BaseHTTPRequestHandler, HTTPServer

HIDRAW = "${deviceInfo.hidrawPath}"
HOST, PORT = "127.0.0.1", 8787

class BridgeHandler(BaseHTTPRequestHandler):
    def _cors(self):
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")

    def do_OPTIONS(self):
        self.send_response(204); self._cors(); self.end_headers()

    def do_GET(self):
        if self.path == "/health":
            exists = os.path.exists(HIDRAW)
            self.send_response(200); self._cors()
            self.send_header("Content-Type", "application/json"); self.end_headers()
            self.wfile.write(json.dumps({"hidraw": HIDRAW, "present": exists}).encode())
            return
        self.send_response(404); self.end_headers()

    def do_POST(self):
        if self.path != "/tx":
            self.send_response(404); self.end_headers(); return
        length = int(self.headers.get("Content-Length", "0"))
        body = json.loads(self.rfile.read(length) or b"{}")
        raw = bytes.fromhex(body.get("hex", "").replace(" ", ""))
        fd = os.open(HIDRAW, os.O_RDWR | os.O_NONBLOCK)
        try:
            os.write(fd, raw)
            rlist, _, _ = select.select([fd], [], [], 0.25)
            rx = os.read(fd, 16) if rlist else b""
        finally:
            os.close(fd)
        self.send_response(200); self._cors()
        self.send_header("Content-Type", "application/json"); self.end_headers()
        self.wfile.write(json.dumps({"tx": raw.hex(" ").upper(), "rx": rx.hex(" ").upper()}).encode())

print(f"DARCY-DAC bridge listening on http://{HOST}:{PORT} -> {HIDRAW}")
HTTPServer((HOST, PORT), BridgeHandler).serve_forever()`;

  return (
    <div className="space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-[#1F2733] pb-5">
        <div>
          <h2 className="text-xl font-semibold tracking-tight text-[#E6EDF3]">
            Android APK & USB Host Bridge
          </h2>
          <p className="mt-1 text-sm text-[#8B949E]">
            Verified {deviceInfo.usbid} Interface 3: HID 1.11 · 70-byte report descriptor · EP 0x03 OUT / 0x83 IN (16-byte Interrupt).
          </p>
        </div>
        <label className="w-full sm:w-64">
          <span className="block text-[11px] text-[#8B949E] mb-1">Local Bridge Endpoint</span>
          <input
            type="text"
            value={bridgeUrl}
            onChange={(e) => setBridgeUrl(e.target.value)}
            className="w-full px-3 py-1.5 rounded-md bg-[#0D1117] border border-[#1F2733] font-mono text-xs text-[#E6EDF3] focus:outline-none focus:border-cyan-500"
          />
        </label>
      </div>

      <section className="p-4 rounded-md bg-[#10141B] border border-[#1F2733] space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-[#E6EDF3]">
            APK Project Ready (GitHub Actions Build)
          </h3>
          <span className="text-xs font-mono text-cyan-400">
            android/ + .github/workflows/build-apk.yml
          </span>
        </div>
        <p className="text-xs text-[#8B949E] leading-relaxed">
          Sync/push this repo to GitHub, then open <strong className="text-[#E6EDF3]">Actions → Build Android APK</strong> to download <span className="font-mono text-[#E6EDF3]">DARCY-DAC-debug.apk</span>. The APK wraps this UI in a WebView with native Kotlin <span className="font-mono text-[#E6EDF3]">UsbManager</span> access to <span className="font-mono text-[#E6EDF3]">31b2:0313</span> Interface 3 (EP 0x03 OUT / 0x83 IN, 16-byte packets) — no Termux required.
        </p>
      </section>

      <CodeBlock
        id="rdesc"
        title="1. Check USB Bus Node & Interface 3 Driver"
        note="When /sys/class/hidraw is empty, check which bus/dev number 2-1 is assigned and whether a driver is bound to 2-1:1.3."
        code={rdescCmd}
        copiedId={copiedId}
        onCopy={handleCopy}
      />

      <CodeBlock
        id="read"
        title="2. Dump 70-Byte HID Report Descriptor via usbfs (No hidraw Needed)"
        note="Issues a standard read-only USB GET_DESCRIPTOR control request directly to /dev/bus/usb/BBB/DDD for Interface 3."
        code={usbfsDumpCmd}
        copiedId={copiedId}
        onCopy={handleCopy}
      />

      <CodeBlock
        id="bridge"
        title="3. Local Termux Root Bridge (darcy_bridge.py)"
        note="Forwards hex frames between a local browser/WebView and /dev/hidraw0 over loopback 127.0.0.1:8787 (16-byte packets)."
        code={pythonBridge}
        copiedId={copiedId}
        onCopy={handleCopy}
      />
    </div>
  );
};
