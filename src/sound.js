export class Sound {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.radio = false;
    this.nextBeat = 0;
    this.beat = 0;
  }
  unlock() {
    if (!this.ctx) {
      const Audio = window.AudioContext || window.webkitAudioContext;
      if (!Audio) return;
      this.ctx = new Audio();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 0.46;
      this.master.connect(this.ctx.destination);
      this.motor = this.ctx.createOscillator();
      this.motor.type = 'sawtooth';
      this.filter = this.ctx.createBiquadFilter();
      this.filter.type = 'lowpass';
      this.filter.frequency.value = 155;
      this.engineGain = this.ctx.createGain();
      this.engineGain.gain.value = 0;
      this.motor.connect(this.filter).connect(this.engineGain).connect(this.master);
      this.motor.start();
      this.noise = this.ctx.createBuffer(1, Math.floor(this.ctx.sampleRate * 0.4), this.ctx.sampleRate);
      const data = this.noise.getChannelData(0);
      for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    }
    if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
  }
  toggle() {
    this.unlock();
    this.muted = !this.muted;
    if (this.muted) this.stopDispatch();
    if (this.ctx) this.master.gain.setTargetAtTime(this.muted ? 0 : 0.46, this.ctx.currentTime, 0.045);
    return this.muted;
  }
  stopDispatch() {
    if (this.transmission) window.speechSynthesis?.cancel();
    this.transmission = null;
  }
  dispatch(text) {
    this.stopDispatch();
    if (this.muted) return;
    this.tone(830, 0.08, 0.12, 'square');
    this.tone(1120, 0.09, 0.09, 'triangle', 0.08);
    if (!window.speechSynthesis || !window.SpeechSynthesisUtterance) return;
    const speech = new SpeechSynthesisUtterance(text);
    speech.lang = 'en-US';
    speech.rate = 1.04;
    speech.pitch = 0.82;
    speech.volume = 0.68;
    this.transmission = speech;
    speech.onend = speech.onerror = () => {
      if (this.transmission === speech) this.transmission = null;
    };
    window.speechSynthesis.speak(speech);
  }
  tone(hz, duration, volume, type = 'sine', delay = 0, endHz = hz) {
    if (!this.ctx || this.muted) return;
    const t = this.ctx.currentTime + delay,
      osc = this.ctx.createOscillator(),
      gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(hz, t);
    osc.frequency.exponentialRampToValueAtTime(Math.max(15, endHz), t + duration);
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(volume, t + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + duration);
    osc.connect(gain).connect(this.master);
    osc.start(t);
    osc.stop(t + duration + 0.01);
    osc.onended = () => {
      osc.disconnect();
      gain.disconnect();
    };
  }
  fx(name) {
    if (name === 'horn') {
      this.tone(277, 0.39, 0.18, 'triangle');
      this.tone(349, 0.4, 0.12, 'sawtooth');
    }
    if (name === 'impact') this.tone(102, 0.17, 0.27, 'triangle', 0, 37);
    if (name === 'glass') {
      this.tone(1680, 0.14, 0.16, 'triangle', 0, 610);
      this.tone(2740, 0.09, 0.11, 'square', 0.022, 1510);
    }
    if (name === 'hydrant') {
      this.tone(129, 0.23, 0.24, 'sawtooth', 0, 52);
      this.tone(620, 0.38, 0.10, 'triangle', 0.04, 345);
    }
    if (name === 'train') {
      this.tone(784, 0.38, 0.12, 'sine');
      this.tone(1047, 0.46, 0.12, 'sine', 0.17);
    }
    if (name === 'grapple-fire') {
      this.tone(970, 0.13, 0.16, 'triangle', 0, 240);
      this.tone(215, 0.07, 0.12, 'sawtooth', 0, 65);
    }
    if (name === 'grapple-catch') {
      this.tone(138, 0.13, 0.21, 'triangle', 0, 49);
      this.tone(1530, 0.06, 0.10, 'square', 0, 410);
    }
    if (name === 'explosion') {
      this.tone(92, 0.57, 0.48, 'triangle', 0, 26);
      this.tone(174, 0.24, 0.28, 'sawtooth', 0, 38);
    }
    if (name === 'pulse') {
      this.tone(740, 0.19, 0.16, 'triangle', 0, 85);
      this.tone(122, 0.14, 0.12, 'sine');
    }
    if (name === 'job') {
      [392, 494, 587, 784].forEach((n, i) => this.tone(n, 0.32, 0.13, 'sine', i * 0.085));
    }
    if (name === 'heat') {
      this.tone(370, 0.12, 0.12, 'square');
      this.tone(466, 0.17, 0.1, 'triangle', 0.15);
    }
    if (name === 'door') this.tone(95, 0.11, 0.18, 'triangle', 0, 47);
    if (name === 'shot') {
      if (!this.ctx || this.muted) return;
      const t = this.ctx.currentTime;
      const src = this.ctx.createBufferSource();
      src.buffer = this.noise;
      const band = this.ctx.createBiquadFilter();
      band.type = 'bandpass';
      band.Q.value = 0.75;
      band.frequency.setValueAtTime(2100, t);
      band.frequency.exponentialRampToValueAtTime(380, t + 0.16);
      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.exponentialRampToValueAtTime(0.5, t + 0.004);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.17);
      src.connect(band).connect(gain).connect(this.master);
      src.start(t);
      src.stop(t + 0.2);
      src.onended = () => {
        src.disconnect();
        band.disconnect();
        gain.disconnect();
      };
      this.tone(170, 0.13, 0.32, 'triangle', 0, 44);
      this.tone(1250, 0.03, 0.08, 'square', 0, 280);
    }
    if (name === 'reload') {
      this.tone(210, 0.05, 0.12, 'square', 0, 105);
      this.tone(165, 0.06, 0.12, 'square', 0.34, 88);
      this.tone(250, 0.045, 0.11, 'square', 1.0, 140);
    }
    if (name === 'empty') this.tone(330, 0.035, 0.08, 'square', 0, 150);
  }
  update(speed, driving, throttle, paused, heat, time) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime,
      rpm = (Math.abs(speed) % 9) / 9;
    this.motor.frequency.setTargetAtTime(30 + rpm * 39 + Math.min(17, Math.abs(speed) * 0.8), t, 0.08);
    this.filter.frequency.setTargetAtTime(125 + rpm * 210, t, 0.11);
    this.engineGain.gain.setTargetAtTime(driving && !paused ? (throttle ? 0.088 : 0.04) : 0, t, 0.08);
    if (heat && Math.floor(time * 2) !== this.sirenBeat && !paused) {
      this.sirenBeat = Math.floor(time * 2);
      this.tone(this.sirenBeat % 2 ? 485 : 610, 0.41, 0.026, 'triangle', 0, this.sirenBeat % 2 ? 610 : 485);
    }
    if (this.radio && driving && !paused && t >= this.nextBeat) {
      const chords = [
        [130.81, 164.81, 196, 246.94],
        [110, 130.81, 164.81, 196],
        [87.31, 110, 130.81, 164.81],
        [98, 123.47, 146.83, 174.61],
      ];
      const chord = chords[Math.floor(this.beat / 16) % 4];
      if (this.beat % 4 === 0) this.tone(chord[0] / 2, 0.42, 0.18, 'sine');
      this.tone(chord[[0, 2, 1, 3, 2, 1, 3, 2][this.beat % 8]] * 2, 0.24, 0.055, 'triangle');
      if (this.beat % 8 === 0) chord.forEach((n) => this.tone(n, 0.89, 0.023, 'sine'));
      this.beat++;
      this.nextBeat = t + 0.19;
    }
  }
}
