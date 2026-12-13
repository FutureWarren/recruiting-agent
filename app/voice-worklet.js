// Audio is emitted as 200 ms little-endian PCM16 frames. The AudioContext runs at 16 kHz.
class OrbitVoiceCapture extends AudioWorkletProcessor {
  constructor() {
    super()
    this.frame = new Int16Array(3200)
    this.offset = 0
  }
  process(inputs, outputs) {
    // Explicitly silent output: never play captured audio back to the microphone.
    for (const channel of outputs[0] || []) channel.fill(0)
    const input = inputs[0]?.[0]
    if (!input) return true
    for (const sample of input) {
      const v = Math.max(-1, Math.min(1, sample))
      this.frame[this.offset++] = v < 0 ? Math.round(v * 32768) : Math.round(v * 32767)
      if (this.offset === this.frame.length) {
        const bytes = new ArrayBuffer(this.frame.length * 2)
        const view = new DataView(bytes)
        for (let i = 0; i < this.frame.length; i++) view.setInt16(i * 2, this.frame[i], true)
        this.port.postMessage(bytes, [bytes])
        this.offset = 0
      }
    }
    return true
  }
}
registerProcessor('orbit-voice-capture', OrbitVoiceCapture)
