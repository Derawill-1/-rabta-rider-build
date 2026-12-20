const fs = require('node:fs');
const path = require('node:path');

const sampleRate = 22050;
const tones = [
  { frequency: 880, duration: 0.16 },
  { frequency: 0, duration: 0.07 },
  { frequency: 1174.66, duration: 0.18 },
  { frequency: 0, duration: 0.07 },
  { frequency: 1567.98, duration: 0.30 },
];
const frames = tones.reduce((sum, tone) => sum + Math.round(sampleRate * tone.duration), 0);
const pcm = Buffer.alloc(frames * 2);
let offset = 0;
for (const tone of tones) {
  const count = Math.round(sampleRate * tone.duration);
  for (let i = 0; i < count; i++) {
    const edge = Math.min(1, i / 180, (count - i) / 260);
    const sample = tone.frequency === 0 ? 0 : Math.sin((2 * Math.PI * tone.frequency * i) / sampleRate) * edge * 0.42;
    pcm.writeInt16LE(Math.max(-1, Math.min(1, sample)) * 32767, offset);
    offset += 2;
  }
}
const wav = Buffer.alloc(44 + pcm.length);
wav.write('RIFF', 0);
wav.writeUInt32LE(36 + pcm.length, 4);
wav.write('WAVE', 8);
wav.write('fmt ', 12);
wav.writeUInt32LE(16, 16);
wav.writeUInt16LE(1, 20);
wav.writeUInt16LE(1, 22);
wav.writeUInt32LE(sampleRate, 24);
wav.writeUInt32LE(sampleRate * 2, 28);
wav.writeUInt16LE(2, 32);
wav.writeUInt16LE(16, 34);
wav.write('data', 36);
wav.writeUInt32LE(pcm.length, 40);
pcm.copy(wav, 44);
const destination = path.join(__dirname, '..', 'assets', 'rabta_alert.wav');
fs.mkdirSync(path.dirname(destination), { recursive: true });
fs.writeFileSync(destination, wav);
process.stdout.write('Generated original RABTA Rider alert sound.\n');
