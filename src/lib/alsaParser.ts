import type { AlsaAltset, ParsedDeviceInfo } from '../types';

export const DEFAULT_ALSA_DUMP = `31b2:0313
KTMicro KZ Acoustics C04 at usb-musb-hdrc-1, full speed : USB Audio

Playback:
  Status: Running
    Interface = 2
    Altset = 2
    Packet Size = 582
    Momentary freq = 96000 Hz (0x60.0000)
  Interface 2
    Altset 1
    Format: S16_LE
    Channels: 2
    Endpoint: 4 OUT (ASYNC)
    Rates: 44100, 48000, 88200, 96000
    Bits: 16
    Channel map: FL FR
  Interface 2
    Altset 2
    Format: S24_3LE
    Channels: 2
    Endpoint: 4 OUT (ASYNC)
    Rates: 44100, 88200, 48000, 96000
    Bits: 24
    Channel map: FL FR

Capture:
  Status: Stop
  Interface 1
    Altset 1
    Format: S16_LE
    Channels: 1
    Endpoint: 4 IN (ASYNC)
    Rates: 48000
    Bits: 16
    Channel map: MONO
  Interface 1
    Altset 2
    Format: S24_3LE
    Channels: 1
    Endpoint: 4 IN (ASYNC)
    Rates: 48000
    Bits: 24
    Channel map: MONO

/sys/bus/usb/devices/2-1:1.3/bInterfaceClass:03
/dev/hidraw0`;

function parseAltsets(section: string): AlsaAltset[] {
  const results: AlsaAltset[] = [];
  const blocks = section.split(/(?=Interface\s+\d+\s*\n\s*Altset\s+\d+)/i);
  for (const block of blocks) {
    const header = block.match(/Interface\s+(\d+)\s*\n\s*Altset\s+(\d+)/i);
    if (!header) continue;
    const format = block.match(/Format:\s*(\S+)/i)?.[1] ?? 'Unknown';
    const channels = parseInt(block.match(/Channels:\s*(\d+)/i)?.[1] ?? '0', 10);
    const endpoint = block.match(/Endpoint:\s*([^\n]+)/i)?.[1]?.trim() ?? '';
    const ratesRaw = block.match(/Rates:\s*([^\n]+)/i)?.[1] ?? '';
    const rates = ratesRaw
      .split(/[,\s]+/)
      .map((s) => parseInt(s, 10))
      .filter((n) => !Number.isNaN(n) && n > 0)
      .sort((a, b) => a - b);
    const bits = parseInt(block.match(/Bits:\s*(\d+)/i)?.[1] ?? '0', 10);
    const channelMap = block.match(/Channel map:\s*([^\n]+)/i)?.[1]?.trim() ?? '';

    results.push({
      interfaceNum: parseInt(header[1], 10),
      altsetNum: parseInt(header[2], 10),
      format,
      channels,
      endpoint,
      rates,
      bits,
      channelMap,
    });
  }
  return results;
}

export function parseAlsaDump(raw: string): ParsedDeviceInfo {
  const usbidMatch = raw.match(/([0-9a-f]{4}:[0-9a-f]{4})/i);
  const usbid = usbidMatch ? usbidMatch[1].toLowerCase() : '0000:0000';
  const [vendorId, productId] = usbid.split(':');

  const descLine = raw.match(/(.+?)\s+at\s+([^,]+),\s*([^:]+):\s*USB Audio/i);
  const productName = descLine ? descLine[1].trim() : 'USB Audio Device';
  const busPath = descLine ? descLine[2].trim() : 'unknown';
  const speed = descLine ? descLine[3].trim() : 'unknown';

  const playbackSplit = raw.split(/Playback:/i);
  const afterPlayback = playbackSplit[1] ?? '';
  const captureSplit = afterPlayback.split(/Capture:/i);
  const playbackSection = captureSplit[0] ?? '';
  const captureSection = captureSplit[1] ?? '';

  const playbackStatus = playbackSection.match(/Status:\s*(\S+)/i)?.[1] ?? 'Unknown';
  const freqMatch = playbackSection.match(/Momentary freq\s*=\s*(\d+)\s*Hz/i);
  const playbackFreqHz = freqMatch ? parseInt(freqMatch[1], 10) : null;

  const captureStatus = captureSection.match(/Status:\s*(\S+)/i)?.[1] ?? 'Unknown';

  const hidInterfaceMatch = raw.match(/(\/sys\/bus\/usb\/devices\/[^\s:]+(?::[^\s]+)?)\/bInterfaceClass:\s*03/i);
  const hidrawMatch = raw.match(/(\/dev\/hidraw\d+)/i);

  return {
    usbid,
    vendorId,
    productId,
    productName,
    busPath,
    speed,
    playbackStatus,
    playbackFreqHz,
    playbackAltsets: parseAltsets(playbackSection),
    captureStatus,
    captureAltsets: parseAltsets(captureSection),
    hidInterface: hidInterfaceMatch ? hidInterfaceMatch[1].split('/').pop() ?? '2-1:1.3' : 'Not detected',
    hidrawPath: hidrawMatch ? hidrawMatch[1] : '/dev/hidraw0',
  };
}
