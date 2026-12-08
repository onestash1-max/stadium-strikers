/**
 * Stadium Strikers — Original Top-Down 2D Arcade Soccer
 * Pure Vanilla JavaScript + HTML5 Canvas 2D + Web Audio API (100% Offline)
 *
 * Architecture Overview:
 *   1. Constants, Pitch Geometry & Team Rosters
 *   2. Synthesized WebAudio Engine (whistle, kick, post clang, crowd cheer, goal horn)
 *   3. Procedural Stadium & Striped Turf Renderer (cached offscreen layer + animated crowd)
 *   4. Match Entities (Ball, Players, Goal Nets, Particles)
 *   5. Physics & Collision System (dribble, charge shots, lofted height, posts, nets)
 *   6. Tactical AI Controller (goalkeeper diving saves, pressing, passing, shooting)
 *   7. Match State Machine (menu, kickoff, playing, goal, fulltime)
 *   8. Staged Screenshot Hydrator (?shot=menu|play|goal|end)
 *   9. Input & Broadcast HUD Wiring + Main Loop
 */

(() => {
  'use strict';

  // =========================================================================
  // 1. CONSTANTS, PITCH GEOMETRY & TEAM ROSTERS
  // =========================================================================
  const CANVAS_W = 1280;
  const CANVAS_H = 800;
  const MATCH_DURATION = 120; // 2-minute match

  const PITCH = {
    left: 128,
    right: 1152,
    top: 118,
    bottom: 710,
    width: 1024,
    height: 592,
    centerX: 640,
    centerY: 414,
    goalHeight: 148,
    goalTop: 340,
    goalBottom: 488,
    goalDepth: 46,
    penW: 158,
    penH: 316,
    sixW: 58,
    sixH: 184,
    centerR: 76,
    penSpotDist: 112,
    postRadius: 5.5,
  };

  const DIFFICULTIES = {
    rookie: { label: 'ROOKIE', aiSpeed: 0.84, aiReact: 0.72, gkSpeed: 0.80, shotErr: 0.24 },
    pro:    { label: 'PRO',    aiSpeed: 0.96, aiReact: 0.90, gkSpeed: 0.95, shotErr: 0.13 },
    legend: { label: 'LEGEND', aiSpeed: 1.05, aiReact: 1.00, gkSpeed: 1.06, shotErr: 0.06 },
  };

  const TEAM_META = {
    blue: {
      name: 'STADIUM FC',
      short: 'BLU',
      primary: '#1f7aff',
      secondary: '#0d47a1',
      trim: '#e6f3ff',
      gkPrimary: '#e9c430',
      gkSecondary: '#a17f08',
      glow: '#58b4ff',
    },
    red: {
      name: 'CRIMSON XI',
      short: 'RED',
      primary: '#e63946',
      secondary: '#991522',
      trim: '#fff0f1',
      gkPrimary: '#1ec8b5',
      gkSecondary: '#0c7c70',
      glow: '#ff7582',
    },
  };

  const ROSTERS = {
    blue: [
      { num: 1,  name: 'M. KERR',  role: 'GK',  hx: 0.045, hy: 0.50, skin: '#f1c29b', hair: '#3b2518' },
      { num: 4,  name: 'D. COLE',  role: 'DEF', hx: 0.24,  hy: 0.28, skin: '#8d5524', hair: '#181414' },
      { num: 5,  name: 'L. SILVA', role: 'DEF', hx: 0.24,  hy: 0.72, skin: '#d99e73', hair: '#241a14' },
      { num: 8,  name: 'J. CHEN',  role: 'MID', hx: 0.40,  hy: 0.34, skin: '#f2c8a2', hair: '#15181e' },
      { num: 9,  name: 'A. VANCE', role: 'FWD', hx: 0.45,  hy: 0.56, skin: '#e8b38c', hair: '#5a3a1e' },
    ],
    red: [
      { num: 1,  name: 'R. VOLK',  role: 'GK',  hx: 0.955, hy: 0.50, skin: '#f3caa6', hair: '#7c5c2b' },
      { num: 3,  name: 'K. SATO',  role: 'DEF', hx: 0.76,  hy: 0.28, skin: '#f0c49d', hair: '#171920' },
      { num: 6,  name: 'T. ROSSI', role: 'DEF', hx: 0.76,  hy: 0.72, skin: '#d89b72', hair: '#2a1d15' },
      { num: 7,  name: 'E. DIAZ',  role: 'MID', hx: 0.60,  hy: 0.66, skin: '#b6784c', hair: '#1d1512' },
      { num: 10, name: 'M. NOVA',  role: 'FWD', hx: 0.55,  hy: 0.44, skin: '#9d6237', hair: '#161414' },
    ],
  };

  // =========================================================================
  // 2. SYNTHESIZED WEBAUDIO SOUND ENGINE (ZERO EXTERNAL FILES)
  // =========================================================================
  class SoundEngine {
    constructor() {
      this.ctx = null;
      this.noiseBuffer = null;
      this.enabled = true;
    }

    ensureContext() {
      if (!this.enabled) return null;
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return null;
      if (!this.ctx) {
        try {
          this.ctx = new AudioCtx();
          this.noiseBuffer = this.createNoiseBuffer(this.ctx, 2.2);
        } catch {
          return null;
        }
      }
      if (this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      return this.ctx;
    }

    unlock() {
      this.ensureContext();
    }

    setEnabled(val) {
      this.enabled = Boolean(val);
    }

    createNoiseBuffer(ctx, durationSec) {
      const len = Math.floor(ctx.sampleRate * durationSec);
      const buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const data = buf.getChannelData(0);
      let b0 = 0, b1 = 0, b2 = 0;
      for (let i = 0; i < len; i++) {
        const white = Math.random() * 2 - 1;
        b0 = 0.997 * b0 + white * 0.029;
        b1 = 0.985 * b1 + white * 0.032;
        b2 = 0.950 * b2 + white * 0.048;
        data[i] = clamp((b0 + b1 + b2 + white * 0.18) * 1.4, -1, 1);
      }
      return buf;
    }

    playClick() {
      const ctx = this.ensureContext();
      if (!ctx) return;
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(640, now);
      osc.frequency.exponentialRampToValueAtTime(340, now + 0.045);
      gain.gain.setValueAtTime(0.08, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.05);
      osc.connect(gain).connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.055);
    }

    playCountdown(isGo) {
      const ctx = this.ensureContext();
      if (!ctx) return;
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(isGo ? 880 : 520, now);
      gain.gain.setValueAtTime(0.11, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + (isGo ? 0.25 : 0.12));
      osc.connect(gain).connect(ctx.destination);
      osc.start(now);
      osc.stop(now + (isGo ? 0.27 : 0.14));
    }

    playKick(power01 = 0.5) {
      const ctx = this.ensureContext();
      if (!ctx) return;
      const now = ctx.currentTime;
      const p = clamp(power01, 0.15, 1);

      // Sub-bass punch
      const osc = ctx.createOscillator();
      const oscGain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(125 + p * 65, now);
      osc.frequency.exponentialRampToValueAtTime(38, now + 0.095 + p * 0.04);
      oscGain.gain.setValueAtTime(0.24 + p * 0.2, now);
      oscGain.gain.exponentialRampToValueAtTime(0.001, now + 0.12 + p * 0.05);
      osc.connect(oscGain).connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.19);

      // Leather snap noise
      if (this.noiseBuffer) {
        const src = ctx.createBufferSource();
        src.buffer = this.noiseBuffer;
        const filter = ctx.createBiquadFilter();
        filter.type = 'bandpass';
        filter.frequency.setValueAtTime(950 + p * 800, now);
        filter.Q.setValueAtTime(1.4, now);
        const nGain = ctx.createGain();
        nGain.gain.setValueAtTime(0.16 + p * 0.16, now);
        nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.065);
        src.connect(filter).connect(nGain).connect(ctx.destination);
        src.start(now, Math.random() * 0.5, 0.08);
      }
    }

    playPostClang() {
      const ctx = this.ensureContext();
      if (!ctx) return;
      const now = ctx.currentTime;
      const freqs = [495, 1140, 1860];
      freqs.forEach((f, idx) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = idx === 0 ? 'triangle' : 'sine';
        osc.frequency.setValueAtTime(f, now);
        osc.frequency.exponentialRampToValueAtTime(f * 0.985, now + 0.35);
        gain.gain.setValueAtTime(0.14 / (idx + 1), now);
        gain.gain.exponentialRampToValueAtTime(0.0008, now + 0.38 - idx * 0.07);
        osc.connect(gain).connect(ctx.destination);
        osc.start(now);
        osc.stop(now + 0.42);
      });
    }

    _whistleBlast(ctx, startAt, duration) {
      const osc1 = ctx.createOscillator();
      const osc2 = ctx.createOscillator();
      const lfo = ctx.createOscillator();
      const lfoGain = ctx.createGain();
      const master = ctx.createGain();

      osc1.type = 'sine';
      osc2.type = 'triangle';
      osc1.frequency.setValueAtTime(2760, startAt);
      osc2.frequency.setValueAtTime(2845, startAt);

      // Pea-whistle flutter
      lfo.type = 'sine';
      lfo.frequency.setValueAtTime(34, startAt);
      lfoGain.gain.setValueAtTime(85, startAt);
      lfo.connect(lfoGain);
      lfoGain.connect(osc1.frequency);
      lfoGain.connect(osc2.frequency);

      master.gain.setValueAtTime(0.001, startAt);
      master.gain.linearRampToValueAtTime(0.13, startAt + 0.02);
      master.gain.setValueAtTime(0.12, startAt + Math.max(0.03, duration - 0.04));
      master.gain.exponentialRampToValueAtTime(0.001, startAt + duration);

      const g2 = ctx.createGain();
      g2.gain.value = 0.4;
      osc1.connect(master);
      osc2.connect(g2).connect(master);
      master.connect(ctx.destination);

      osc1.start(startAt);
      osc2.start(startAt);
      lfo.start(startAt);
      osc1.stop(startAt + duration + 0.02);
      osc2.stop(startAt + duration + 0.02);
      lfo.stop(startAt + duration + 0.02);

      // Subtle breath hiss
      if (this.noiseBuffer) {
        const noise = ctx.createBufferSource();
        noise.buffer = this.noiseBuffer;
        const bp = ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.value = 3400;
        bp.Q.value = 2.5;
        const ng = ctx.createGain();
        ng.gain.setValueAtTime(0.03, startAt);
        ng.gain.exponentialRampToValueAtTime(0.001, startAt + duration);
        noise.connect(bp).connect(ng).connect(ctx.destination);
        noise.start(startAt, 0.1, duration + 0.02);
      }
    }

    playWhistle(mode = 'kickoff') {
      const ctx = this.ensureContext();
      if (!ctx) return;
      const now = ctx.currentTime + 0.01;
      if (mode === 'fulltime') {
        this._whistleBlast(ctx, now, 0.22);
        this._whistleBlast(ctx, now + 0.30, 0.22);
        this._whistleBlast(ctx, now + 0.62, 0.72);
      } else if (mode === 'goal') {
        this._whistleBlast(ctx, now, 0.45);
      } else {
        this._whistleBlast(ctx, now, 0.32);
      }
    }

    playCrowdCheer(intensity = 0.85, duration = 2.0) {
      const ctx = this.ensureContext();
      if (!ctx || !this.noiseBuffer) return;
      const now = ctx.currentTime;
      const formants = [460, 980, 1950];
      formants.forEach((freq, i) => {
        const src = ctx.createBufferSource();
        src.buffer = this.noiseBuffer;
        src.loop = true;
        const filter = ctx.createBiquadFilter();
        filter.type = 'bandpass';
        filter.frequency.setValueAtTime(freq * 0.85, now);
        filter.frequency.linearRampToValueAtTime(freq * 1.15, now + 0.35);
        filter.frequency.linearRampToValueAtTime(freq * 0.92, now + duration);
        filter.Q.value = i === 1 ? 1.8 : 2.2;

        const gain = ctx.createGain();
        const peak = (0.14 * intensity) / (i === 2 ? 1.7 : 1.0);
        gain.gain.setValueAtTime(0.001, now);
        gain.gain.linearRampToValueAtTime(peak, now + 0.18);
        gain.gain.setValueAtTime(peak * 0.85, now + duration * 0.55);
        gain.gain.exponentialRampToValueAtTime(0.001, now + duration);

        src.connect(filter).connect(gain).connect(ctx.destination);
        src.start(now, Math.random() * 0.7);
        src.stop(now + duration + 0.05);
      });
    }

    playGoalHorn() {
      const ctx = this.ensureContext();
      if (!ctx) return;
      const now = ctx.currentTime;
      // Rich stadium brass airhorn chord
      const notes = [174.61, 261.63, 349.23, 351.8];
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(1450, now);
      filter.frequency.exponentialRampToValueAtTime(680, now + 1.35);

      const master = ctx.createGain();
      master.gain.setValueAtTime(0.001, now);
      master.gain.linearRampToValueAtTime(0.15, now + 0.05);
      master.gain.setValueAtTime(0.14, now + 0.85);
      master.gain.exponentialRampToValueAtTime(0.001, now + 1.45);
      filter.connect(master).connect(ctx.destination);

      notes.forEach((freq) => {
        const osc = ctx.createOscillator();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(freq, now);
        osc.connect(filter);
        osc.start(now);
        osc.stop(now + 1.5);
      });

      this.playCrowdCheer(1.0, 2.5);
    }
  }

  // =========================================================================
  // 3. MATH & UTILITY HELPERS
  // =========================================================================
  function clamp(v, min, max) {
    return v < min ? min : v > max ? max : v;
  }

  function lerp(a, b, t) {
    return a + (b - a) * t;
  }

  function dist(x1, y1, x2, y2) {
    return Math.hypot(x2 - x1, y2 - y1);
  }

  function angleDiff(a, b) {
    let d = b - a;
    while (d > Math.PI) d -= Math.PI * 2;
    while (d < -Math.PI) d += Math.PI * 2;
    return d;
  }

  function formatClock(sec) {
    const s = Math.max(0, Math.ceil(sec));
    const m = Math.floor(s / 60);
    const rem = s % 60;
    return `${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
  }

  function mulberry32(seed) {
    let a = seed >>> 0;
    return function () {
      a |= 0;
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // =========================================================================
  // 4. PROCEDURAL STADIUM & CROWD SYSTEM
  // =========================================================================
  function buildStaticStadiumLayer() {
    const off = document.createElement('canvas');
    off.width = CANVAS_W;
    off.height = CANVAS_H;
    const g = off.getContext('2d');
    const rand = mulberry32(20261208);

    // 1. Deep night concrete stadium bowl background
    const bowlGrad = g.createRadialGradient(
      PITCH.centerX, PITCH.centerY, 260,
      PITCH.centerX, PITCH.centerY, 790
    );
    bowlGrad.addColorStop(0, '#172334');
    bowlGrad.addColorStop(0.65, '#101927');
    bowlGrad.addColorStop(1, '#090f18');
    g.fillStyle = bowlGrad;
    g.fillRect(0, 0, CANVAS_W, CANVAS_H);

    // 2. Tiered concrete stand seating terraces (all 4 sides)
    g.strokeStyle = 'rgba(255, 255, 255, 0.05)';
    g.lineWidth = 1.5;
    for (let row = 0; row < 5; row++) {
      const yTop = 18 + row * 14;
      g.fillStyle = row % 2 === 0 ? 'rgba(26, 38, 56, 0.72)' : 'rgba(18, 28, 43, 0.72)';
      g.fillRect(72, yTop, CANVAS_W - 144, 12);

      const yBot = 736 + row * 13;
      if (yBot < CANVAS_H) {
        g.fillRect(72, yBot, CANVAS_W - 144, 11);
      }
    }
    for (let col = 0; col < 4; col++) {
      const xL = 12 + col * 14;
      const xR = CANVAS_W - 24 - col * 14;
      g.fillStyle = col % 2 === 0 ? 'rgba(26, 38, 56, 0.72)' : 'rgba(18, 28, 43, 0.72)';
      g.fillRect(xL, 96, 12, CANVAS_H - 192);
      g.fillRect(xR, 96, 12, CANVAS_H - 192);
    }

    // Stadium concrete stair aisles
    g.fillStyle = 'rgba(210, 224, 245, 0.08)';
    [220, 440, 840, 1060].forEach((ax) => {
      g.fillRect(ax - 7, 10, 14, 78);
      g.fillRect(ax - 7, 734, 14, 66);
    });
    [225, 600].forEach((ay) => {
      g.fillRect(8, ay - 6, 62, 12);
      g.fillRect(CANVAS_W - 70, ay - 6, 62, 12);
    });

    // 3. Outer dark turf apron surrounding pitch
    const apronPadX = 56;
    const apronPadY = 26;
    g.fillStyle = '#1b5a32';
    g.fillRect(
      PITCH.left - apronPadX,
      PITCH.top - apronPadY,
      PITCH.width + apronPadX * 2,
      PITCH.height + apronPadY * 2
    );

    // Subtle track border around apron
    g.strokeStyle = 'rgba(255, 255, 255, 0.12)';
    g.lineWidth = 2;
    g.strokeRect(
      PITCH.left - apronPadX,
      PITCH.top - apronPadY,
      PITCH.width + apronPadX * 2,
      PITCH.height + apronPadY * 2
    );

    // 4. LED Perimeter Advertising Boards (100% original fictional stadium sponsors)
    drawLedBoards(g);

    // 5. Team Dugouts along bottom touchline
    drawDugout(g, 250, PITCH.bottom + 14, 130, 12, TEAM_META.blue.primary, 'HOME');
    drawDugout(g, 900, PITCH.bottom + 14, 130, 12, TEAM_META.red.primary, 'AWAY');

    // 6. Vibrant Striped Mowed Pitch Turf
    const stripes = 16;
    const stripeW = PITCH.width / stripes;
    for (let i = 0; i < stripes; i++) {
      const sx = PITCH.left + i * stripeW;
      g.fillStyle = i % 2 === 0 ? '#2d934c' : '#257f41';
      g.fillRect(sx, PITCH.top, stripeW + 0.5, PITCH.height);
    }

    // Subtle horizontal cross-mow sheen
    for (let j = 0; j < 8; j++) {
      if (j % 2 === 0) {
        g.fillStyle = 'rgba(255, 255, 255, 0.022)';
        g.fillRect(PITCH.left, PITCH.top + (j * PITCH.height) / 8, PITCH.width, PITCH.height / 8);
      }
    }

    // Procedural fine grass texture speckles
    for (let k = 0; k < 4200; k++) {
      const gx = PITCH.left + rand() * PITCH.width;
      const gy = PITCH.top + rand() * PITCH.height;
      g.fillStyle = rand() > 0.5 ? 'rgba(255, 255, 255, 0.032)' : 'rgba(0, 32, 12, 0.045)';
      g.fillRect(gx, gy, 2, 1.5);
    }

    // Subtle midfield watermark ring inside center circle
    g.save();
    g.beginPath();
    g.arc(PITCH.centerX, PITCH.centerY, PITCH.centerR * 0.56, 0, Math.PI * 2);
    g.fillStyle = 'rgba(255, 255, 255, 0.045)';
    g.fill();
    g.restore();

    // 7. Crisp White Chalk Pitch Lines
    g.save();
    g.strokeStyle = 'rgba(246, 252, 248, 0.92)';
    g.fillStyle = 'rgba(246, 252, 248, 0.94)';
    g.lineWidth = 3;
    g.lineCap = 'round';
    g.lineJoin = 'round';

    // Outer boundary
    g.strokeRect(PITCH.left, PITCH.top, PITCH.width, PITCH.height);

    // Halfway line
    g.beginPath();
    g.moveTo(PITCH.centerX, PITCH.top);
    g.lineTo(PITCH.centerX, PITCH.bottom);
    g.stroke();

    // Center circle & center spot
    g.beginPath();
    g.arc(PITCH.centerX, PITCH.centerY, PITCH.centerR, 0, Math.PI * 2);
    g.stroke();
    g.beginPath();
    g.arc(PITCH.centerX, PITCH.centerY, 4.5, 0, Math.PI * 2);
    g.fill();

    // Left penalty area, 6-yard box, penalty spot & D-arc
    const penTop = PITCH.centerY - PITCH.penH / 2;
    const sixTop = PITCH.centerY - PITCH.sixH / 2;
    g.strokeRect(PITCH.left, penTop, PITCH.penW, PITCH.penH);
    g.strokeRect(PITCH.left, sixTop, PITCH.sixW, PITCH.sixH);
    g.beginPath();
    g.arc(PITCH.left + PITCH.penSpotDist, PITCH.centerY, 3.8, 0, Math.PI * 2);
    g.fill();
    g.beginPath();
    g.arc(PITCH.left + PITCH.penSpotDist, PITCH.centerY, 64, -0.66, 0.66);
    g.stroke();

    // Right penalty area, 6-yard box, penalty spot & D-arc
    g.strokeRect(PITCH.right - PITCH.penW, penTop, PITCH.penW, PITCH.penH);
    g.strokeRect(PITCH.right - PITCH.sixW, sixTop, PITCH.sixW, PITCH.sixH);
    g.beginPath();
    g.arc(PITCH.right - PITCH.penSpotDist, PITCH.centerY, 3.8, 0, Math.PI * 2);
    g.fill();
    g.beginPath();
    g.arc(PITCH.right - PITCH.penSpotDist, PITCH.centerY, 64, Math.PI - 0.66, Math.PI + 0.66);
    g.stroke();

    // Corner arcs
    const cr = 18;
    g.beginPath(); g.arc(PITCH.left, PITCH.top, cr, 0, Math.PI * 0.5); g.stroke();
    g.beginPath(); g.arc(PITCH.right, PITCH.top, cr, Math.PI * 0.5, Math.PI); g.stroke();
    g.beginPath(); g.arc(PITCH.right, PITCH.bottom, cr, Math.PI, Math.PI * 1.5); g.stroke();
    g.beginPath(); g.arc(PITCH.left, PITCH.bottom, cr, Math.PI * 1.5, Math.PI * 2); g.stroke();
    g.restore();

    // 8. Corner Floodlight Tower Bases (lights themselves drawn dynamically on top)
    const towers = [
      { x: 34, y: 34 },
      { x: CANVAS_W - 34, y: 34 },
      { x: 34, y: CANVAS_H - 34 },
      { x: CANVAS_W - 34, y: CANVAS_H - 34 },
    ];
    towers.forEach((t) => {
      g.fillStyle = '#202e44';
      g.beginPath();
      g.arc(t.x, t.y, 20, 0, Math.PI * 2);
      g.fill();
      g.strokeStyle = 'rgba(255, 255, 255, 0.28)';
      g.lineWidth = 2;
      g.stroke();
    });

    return off;
  }

  function drawLedBoards(g) {
    const panels = [
      { text: 'STADIUM STRIKERS', bg: '#0c2345', fg: '#6cc0ff' },
      { text: 'FLOODLIGHT CUP',   bg: '#2c1705', fg: '#ffd166' },
      { text: 'TURBO BOOTS',      bg: '#102e20', fg: '#5cf29c' },
      { text: 'GOAL LINE TECH',   bg: '#381018', fg: '#ff8592' },
      { text: 'FAIR PLAY 5v5',    bg: '#192238', fg: '#e5eefb' },
      { text: 'SOLAR KICK',       bg: '#2b2007', fg: '#ffcf56' },
    ];

    const segCount = 6;
    const totalW = PITCH.width;
    const segW = totalW / segCount;
    const yTop = PITCH.top - 22;

    g.save();
    g.font = '800 9.5px "Segoe UI", system-ui, sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';

    for (let i = 0; i < segCount; i++) {
      const p = panels[i % panels.length];
      const x = PITCH.left + i * segW;
      g.fillStyle = p.bg;
      g.fillRect(x + 2, yTop, segW - 4, 13);
      g.strokeStyle = 'rgba(255, 255, 255, 0.22)';
      g.lineWidth = 1;
      g.strokeRect(x + 2, yTop, segW - 4, 13);
      g.fillStyle = p.fg;
      g.fillText(p.text, x + segW * 0.5, yTop + 6.8);
    }
    g.restore();
  }

  function drawDugout(g, x, y, w, h, accentColor, label) {
    g.save();
    g.fillStyle = 'rgba(8, 14, 24, 0.85)';
    g.fillRect(x, y, w, h);
    g.fillStyle = accentColor;
    g.fillRect(x, y, w, 3);
    g.strokeStyle = 'rgba(255, 255, 255, 0.22)';
    g.lineWidth = 1;
    g.strokeRect(x, y, w, h);
    g.fillStyle = 'rgba(235, 244, 255, 0.72)';
    g.font = '800 8px "Segoe UI", system-ui, sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(label + ' BENCH', x + w / 2, y + h * 0.64);
    g.restore();
  }

  function generateCrowdDots() {
    const rand = mulberry32(991731);
    const crowd = [];
    const neutralColors = ['#dce6f4', '#9fb3cc', '#f3c65f', '#6d829e', '#e8eef5', '#425772'];
    const blueFans = ['#2589ff', '#58b4ff', '#1658c7', '#e8f3ff', '#ffd166'];
    const redFans = ['#e63946', '#ff7582', '#b31b29', '#fff0f1', '#ffd166'];

    const pickColor = (x) => {
      const r = rand();
      if (x < CANVAS_W * 0.45) {
        return r < 0.62 ? blueFans[Math.floor(rand() * blueFans.length)] : neutralColors[Math.floor(rand() * neutralColors.length)];
      }
      if (x > CANVAS_W * 0.55) {
        return r < 0.62 ? redFans[Math.floor(rand() * redFans.length)] : neutralColors[Math.floor(rand() * neutralColors.length)];
      }
      if (r < 0.32) return blueFans[Math.floor(rand() * blueFans.length)];
      if (r < 0.64) return redFans[Math.floor(rand() * redFans.length)];
      return neutralColors[Math.floor(rand() * neutralColors.length)];
    };

    const nearAisleX = (x) => [220, 440, 840, 1060].some((ax) => Math.abs(x - ax) < 12);
    const nearAisleY = (y) => [225, 600].some((ay) => Math.abs(y - ay) < 11);

    // Top stand rows
    for (let row = 0; row < 5; row++) {
      const y = 24 + row * 14;
      for (let x = 84; x <= CANVAS_W - 84; x += 15) {
        if (nearAisleX(x)) continue;
        if (rand() < 0.12) continue;
        crowd.push({
          x: x + (rand() - 0.5) * 5,
          y: y + (rand() - 0.5) * 3,
          r: 3.1 + rand() * 1.4,
          color: pickColor(x),
          phase: rand() * Math.PI * 2,
          speed: 2.2 + rand() * 2.2,
          teamBias: x < CANVAS_W * 0.5 ? 'blue' : 'red',
          flashSeed: rand(),
        });
      }
    }

    // Bottom stand rows
    for (let row = 0; row < 4; row++) {
      const y = 742 + row * 14;
      for (let x = 84; x <= CANVAS_W - 84; x += 16) {
        if (nearAisleX(x)) continue;
        if (rand() < 0.14) continue;
        crowd.push({
          x: x + (rand() - 0.5) * 5,
          y: y + (rand() - 0.5) * 3,
          r: 3.1 + rand() * 1.3,
          color: pickColor(x),
          phase: rand() * Math.PI * 2,
          speed: 2.0 + rand() * 2.1,
          teamBias: x < CANVAS_W * 0.5 ? 'blue' : 'red',
          flashSeed: rand(),
        });
      }
    }

    // Left stand behind Blue goal
    for (let col = 0; col < 4; col++) {
      const x = 18 + col * 14;
      for (let y = 104; y <= CANVAS_H - 104; y += 15) {
        if (nearAisleY(y)) continue;
        if (rand() < 0.14) continue;
        crowd.push({
          x: x + (rand() - 0.5) * 3,
          y: y + (rand() - 0.5) * 4,
          r: 3.0 + rand() * 1.3,
          color: rand() < 0.72 ? blueFans[Math.floor(rand() * blueFans.length)] : neutralColors[Math.floor(rand() * neutralColors.length)],
          phase: rand() * Math.PI * 2,
          speed: 2.1 + rand() * 2.3,
          teamBias: 'blue',
          flashSeed: rand(),
        });
      }
    }

    // Right stand behind Red goal
    for (let col = 0; col < 4; col++) {
      const x = CANVAS_W - 18 - col * 14;
      for (let y = 104; y <= CANVAS_H - 104; y += 15) {
        if (nearAisleY(y)) continue;
        if (rand() < 0.14) continue;
        crowd.push({
          x: x + (rand() - 0.5) * 3,
          y: y + (rand() - 0.5) * 4,
          r: 3.0 + rand() * 1.3,
          color: rand() < 0.72 ? redFans[Math.floor(rand() * redFans.length)] : neutralColors[Math.floor(rand() * neutralColors.length)],
          phase: rand() * Math.PI * 2,
          speed: 2.1 + rand() * 2.3,
          teamBias: 'red',
          flashSeed: rand(),
        });
      }
    }

    return crowd;
  }

  // =========================================================================
  // 5. MAIN GAME ENGINE
  // =========================================================================
  class StadiumStrikersGame {
    constructor() {
      this.canvas = document.getElementById('pitch-canvas');
      this.ctx = this.canvas.getContext('2d');

      // DOM HUD references
      this.ui = {
        scoreboard: document.getElementById('scoreboard'),
        scoreBlue: document.getElementById('score-blue'),
        scoreRed: document.getElementById('score-red'),
        clock: document.getElementById('match-clock'),
        period: document.getElementById('match-period'),
        btnSoundHud: document.getElementById('btn-sound-hud'),
        btnMenuHud: document.getElementById('btn-menu-hud'),
        eventToast: document.getElementById('event-toast'),
        kickoffOverlay: document.getElementById('kickoff-overlay'),
        kickoffSub: document.getElementById('kickoff-subtitle'),
        kickoffNum: document.getElementById('kickoff-number'),
        goalOverlay: document.getElementById('goal-overlay'),
        goalBanner: document.getElementById('goal-banner'),
        goalTeamLabel: document.getElementById('goal-team-label'),
        goalScorer: document.getElementById('goal-scorer'),
        goalTime: document.getElementById('goal-time'),
        goalSpeed: document.getElementById('goal-speed'),
        goalScoreBlue: document.getElementById('goal-score-blue'),
        goalScoreRed: document.getElementById('goal-score-red'),
        controlsBar: document.getElementById('controls-bar'),
        activePlayerName: document.getElementById('active-player-name'),
        menuOverlay: document.getElementById('menu-overlay'),
        btnPlay: document.getElementById('btn-play'),
        btnSoundMenu: document.getElementById('btn-sound-menu'),
        diffButtons: Array.from(document.querySelectorAll('.seg-btn[data-diff]')),
        fulltimeOverlay: document.getElementById('fulltime-overlay'),
        resultHeadline: document.getElementById('result-headline'),
        resultSubline: document.getElementById('result-subline'),
        ftScoreBlue: document.getElementById('ft-score-blue'),
        ftScoreRed: document.getElementById('ft-score-red'),
        ftStatsPanel: document.getElementById('ft-stats-panel'),
        ftMvpName: document.getElementById('ft-mvp-name'),
        btnRematch: document.getElementById('btn-rematch'),
        btnBackMenu: document.getElementById('btn-back-menu'),
      };

      this.sound = new SoundEngine();
      this.staticStadium = buildStaticStadiumLayer();
      this.crowd = generateCrowdDots();

      // Match & Game State
      this.state = 'menu'; // 'menu' | 'kickoff' | 'playing' | 'goal' | 'fulltime'
      this.difficulty = 'pro';
      this.time = 0;
      this.matchTime = MATCH_DURATION;
      this.score = { blue: 0, red: 0 };
      this.kickoffTeam = 'blue';
      this.kickoffTimer = 0;
      this.lastCountdownDigit = 4;
      this.goalTimer = 0;
      this.goalFlash = 0;
      this.goalFlashTeam = 'blue';
      this.lastGoalInfo = null;
      this.screenShake = 0;
      this.toastTimer = 0;
      this.stagedFreeze = false;

      // Net ripple state for both goals
      this.nets = {
        left:  { bulge: 0, vel: 0, impactY: PITCH.centerY },
        right: { bulge: 0, vel: 0, impactY: PITCH.centerY },
      };

      // Match statistics
      this.stats = this.createEmptyStats();

      // Entities
      this.players = [];
      this.activeBlueId = null;
      this.ball = this.createBall();
      this.particles = [];
      this.rings = [];

      // Input state
      this.keys = new Set();
      this.spaceHeld = false;
      this.shotCharge = 0;
      this.spaceWasOwner = false;

      this.initTeams();
      this.resetPositionsForKickoff('blue');
      this.bindEvents();

      // Handle staged ?shot= URL parameter for deterministic real renders
      const shotParam = new URLSearchParams(window.location.search).get('shot');
      if (shotParam) {
        this.applyStagedShot(shotParam.toLowerCase());
      } else {
        this.enterMenu();
      }

      // Draw initial frame synchronously so headless captures never see a blank frame
      this.render();

      this.lastFrameTs = performance.now();
      requestAnimationFrame((ts) => this.loop(ts));
    }

    createEmptyStats() {
      return {
        possession: { blue: 1, red: 1 },
        shots: { blue: 0, red: 0 },
        onTarget: { blue: 0, red: 0 },
        saves: { blue: 0, red: 0 },
        tackles: { blue: 0, red: 0 },
        goalsLog: [], // { team, name, num, timeStr, speedKmh }
      };
    }

    createBall() {
      return {
        x: PITCH.centerX,
        y: PITCH.centerY,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        radius: 9,
        rot: 0,
        spin: 0,
        owner: null,
        lastTouchTeam: null,
        lastTouchPlayer: null,
        shotTracked: false,
        shotTeam: null,
        shotSpeedKmh: 0,
        trail: [],
      };
    }

    initTeams() {
      this.players = [];
      ['blue', 'red'].forEach((team) => {
        ROSTERS[team].forEach((spec, idx) => {
          const id = `${team}-${spec.num}`;
          const hx = PITCH.left + spec.hx * PITCH.width;
          const hy = PITCH.top + spec.hy * PITCH.height;
          this.players.push({
            id,
            team,
            idx,
            num: spec.num,
            name: spec.name,
            role: spec.role,
            skin: spec.skin,
            hair: spec.hair,
            homeX: hx,
            homeY: hy,
            x: hx,
            y: hy,
            vx: 0,
            vy: 0,
            facing: team === 'blue' ? 0 : Math.PI,
            radius: 14.5,
            stamina: 1,
            stridePhase: idx * 1.1,
            kickCooldown: 0,
            stunTimer: 0,
            tackleTimer: 0,
            diveTimer: 0,
            diveDirY: 0,
            aiHoldTimer: 0,
            aiDecisionCooldown: 0,
            celebrateOffset: (idx - 2) * 0.45,
          });
        });
      });
      this.activeBlueId = 'blue-9';
    }

    resetPositionsForKickoff(kickoffTeam) {
      this.kickoffTeam = kickoffTeam;
      this.ball = this.createBall();
      this.nets.left.bulge = 0; this.nets.left.vel = 0;
      this.nets.right.bulge = 0; this.nets.right.vel = 0;
      this.spaceHeld = false;
      this.shotCharge = 0;

      for (const p of this.players) {
        p.x = p.homeX;
        p.y = p.homeY;
        p.vx = 0;
        p.vy = 0;
        p.facing = p.team === 'blue' ? 0 : Math.PI;
        p.stamina = 1;
        p.kickCooldown = 0;
        p.stunTimer = 0;
        p.tackleTimer = 0;
        p.diveTimer = 0;
        p.aiHoldTimer = 0;

        // Place kickoff striker near center spot
        if (p.role === 'FWD') {
          if (p.team === kickoffTeam) {
            p.x = PITCH.centerX + (p.team === 'blue' ? -24 : 24);
            p.y = PITCH.centerY;
          } else {
            p.x = PITCH.centerX + (p.team === 'blue' ? -96 : 96);
            p.y = PITCH.centerY;
          }
        }
      }
      this.activeBlueId = 'blue-9';
      this.updateActivePlayerLabel();
    }

    // =========================================================================
    // 6. INPUT & UI EVENT BINDING
    // =========================================================================
    bindEvents() {
      const unlockAudio = () => this.sound.unlock();

      window.addEventListener('keydown', (e) => {
        unlockAudio();
        if (this.stagedFreeze) this.stagedFreeze = false;

        const code = e.code;
        if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(code)) {
          e.preventDefault();
        }

        if (code === 'KeyM') {
          this.toggleSound();
          return;
        }

        if (this.state === 'menu' && (code === 'Enter' || code === 'Space')) {
          this.sound.playClick();
          this.startNewMatch();
          return;
        }

        if (this.state === 'fulltime' && (code === 'Enter' || code === 'KeyR')) {
          this.sound.playClick();
          this.startNewMatch();
          return;
        }

        if (this.state === 'playing' && !this.keys.has(code)) {
          if (code === 'KeyQ' || code === 'Tab') {
            e.preventDefault();
            this.switchToNearestBluePlayer(true);
          }
          if (code === 'Space') {
            this.onSpaceDown();
          }
        }

        this.keys.add(code);
      });

      window.addEventListener('keyup', (e) => {
        const code = e.code;
        this.keys.delete(code);
        if (code === 'Space' && this.spaceHeld) {
          this.onSpaceUp();
        }
      });

      window.addEventListener('blur', () => {
        this.keys.clear();
        this.spaceHeld = false;
        this.shotCharge = 0;
      });

      // Menu & HUD buttons
      this.ui.btnPlay.addEventListener('click', () => {
        unlockAudio();
        this.stagedFreeze = false;
        this.sound.playClick();
        this.startNewMatch();
      });

      this.ui.btnRematch.addEventListener('click', () => {
        unlockAudio();
        this.stagedFreeze = false;
        this.sound.playClick();
        this.startNewMatch();
      });

      this.ui.btnBackMenu.addEventListener('click', () => {
        unlockAudio();
        this.stagedFreeze = false;
        this.sound.playClick();
        this.enterMenu();
      });

      this.ui.btnMenuHud.addEventListener('click', () => {
        unlockAudio();
        this.stagedFreeze = false;
        this.sound.playClick();
        this.enterMenu();
      });

      this.ui.btnSoundHud.addEventListener('click', () => {
        unlockAudio();
        this.toggleSound();
      });

      this.ui.btnSoundMenu.addEventListener('click', () => {
        unlockAudio();
        this.toggleSound();
      });

      this.ui.diffButtons.forEach((btn) => {
        btn.addEventListener('click', () => {
          unlockAudio();
          this.sound.playClick();
          this.difficulty = btn.dataset.diff || 'pro';
          this.ui.diffButtons.forEach((b) => b.classList.toggle('active', b === btn));
        });
      });
    }

    toggleSound() {
      this.sound.setEnabled(!this.sound.enabled);
      if (this.sound.enabled) this.sound.playClick();
      this.syncSoundButtons();
    }

    syncSoundButtons() {
      const on = this.sound.enabled;
      this.ui.btnSoundHud.textContent = on ? 'SFX ON' : 'SFX OFF';
      this.ui.btnSoundMenu.textContent = on ? 'SYNTH SFX: ON' : 'SYNTH SFX: OFF';
      this.ui.btnSoundMenu.classList.toggle('active', on);
    }

    onSpaceDown() {
      if (this.state !== 'playing') return;
      const active = this.getActiveBluePlayer();
      if (!active) return;

      if (this.ball.owner === active) {
        this.spaceHeld = true;
        this.spaceWasOwner = true;
        this.shotCharge = 0.08;
      } else {
        // Attempt tackle lunge if near ball, otherwise switch to closest defender
        const dBall = dist(active.x, active.y, this.ball.x, this.ball.y);
        if (dBall < 68 && active.tackleTimer <= 0 && active.stunTimer <= 0) {
          this.performTackle(active);
        } else {
          this.switchToNearestBluePlayer(false);
        }
      }
    }

    onSpaceUp() {
      this.spaceHeld = false;
      if (this.state !== 'playing') {
        this.shotCharge = 0;
        return;
      }
      const active = this.getActiveBluePlayer();
      if (active && this.ball.owner === active && this.spaceWasOwner) {
        this.executePlayerKick(active, this.shotCharge);
      }
      this.shotCharge = 0;
      this.spaceWasOwner = false;
    }

    // =========================================================================
    // 7. STATE TRANSITIONS
    // =========================================================================
    enterMenu() {
      this.state = 'menu';
      this.particles = [];
      this.rings = [];
      this.score = { blue: 0, red: 0 };
      this.matchTime = MATCH_DURATION;
      this.resetPositionsForKickoff('blue');
      this.updateScoreboardDOM();
      this.syncOverlays();
    }

    startNewMatch() {
      this.score = { blue: 0, red: 0 };
      this.matchTime = MATCH_DURATION;
      this.stats = this.createEmptyStats();
      this.particles = [];
      this.rings = [];
      this.goalFlash = 0;
      this.lastGoalInfo = null;
      this.updateScoreboardDOM();
      this.beginKickoff('blue', 'MATCH KICKOFF');
    }

    beginKickoff(team, subtitle = 'KICKOFF') {
      this.state = 'kickoff';
      this.kickoffTimer = 2.35;
      this.lastCountdownDigit = 4;
      this.resetPositionsForKickoff(team);
      this.ui.kickoffSub.textContent = subtitle;
      this.ui.kickoffNum.textContent = '3';
      this.syncOverlays();
    }

    triggerGoal(scoringTeam) {
      if (this.state !== 'playing') return;
      this.state = 'goal';
      this.score[scoringTeam] += 1;
      this.goalTimer = 2.85;
      this.goalFlash = 1.0;
      this.goalFlashTeam = scoringTeam;
      this.screenShake = 11;
      this.spaceHeld = false;
      this.shotCharge = 0;

      // Identify scorer (prefer last player on scoring team; fallback to FWD)
      let scorer = this.ball.lastTouchPlayer;
      if (!scorer || scorer.team !== scoringTeam) {
        scorer = this.players.find((p) => p.team === scoringTeam && p.role === 'FWD');
      }

      const speedKmh = Math.max(46, Math.round(this.ball.shotSpeedKmh || Math.hypot(this.ball.vx, this.ball.vy) * 0.145));
      const timeStr = formatClock(this.matchTime);
      this.lastGoalInfo = {
        team: scoringTeam,
        name: scorer ? scorer.name : 'STRIKER',
        num: scorer ? scorer.num : 9,
        timeStr,
        speedKmh,
      };
      this.stats.goalsLog.push(this.lastGoalInfo);

      // Update goal overlay DOM
      const meta = TEAM_META[scoringTeam];
      this.ui.goalBanner.classList.toggle('team-blue', scoringTeam === 'blue');
      this.ui.goalBanner.classList.toggle('team-red', scoringTeam === 'red');
      this.ui.goalTeamLabel.textContent = `${meta.name} SCORES!`;
      this.ui.goalScorer.textContent = `#${this.lastGoalInfo.num} ${this.lastGoalInfo.name}`;
      this.ui.goalTime.textContent = timeStr;
      this.ui.goalSpeed.textContent = `${speedKmh} KM/H`;
      this.ui.goalScoreBlue.textContent = String(this.score.blue);
      this.ui.goalScoreRed.textContent = String(this.score.red);

      // Net ripple & celebratory particle explosion
      const goalX = scoringTeam === 'blue' ? PITCH.right + 16 : PITCH.left - 16;
      const goalY = clamp(this.ball.y, PITCH.goalTop + 14, PITCH.goalBottom - 14);
      const net = scoringTeam === 'blue' ? this.nets.right : this.nets.left;
      net.impactY = goalY;
      net.vel = 260;

      this.spawnGoalCelebrationParticles(goalX, goalY, scoringTeam);
      this.updateScoreboardDOM();
      this.syncOverlays();

      this.sound.playWhistle('goal');
      this.sound.playGoalHorn();
    }

    triggerFullTime() {
      this.state = 'fulltime';
      this.matchTime = 0;
      this.spaceHeld = false;
      this.shotCharge = 0;
      this.updateScoreboardDOM();
      this.populateFullTimeModal();
      this.syncOverlays();
      this.sound.playWhistle('fulltime');
      this.sound.playCrowdCheer(0.9, 2.4);
    }

    populateFullTimeModal() {
      const b = this.score.blue;
      const r = this.score.red;
      this.ui.ftScoreBlue.textContent = String(b);
      this.ui.ftScoreRed.textContent = String(r);

      this.ui.resultHeadline.classList.remove('blue-win', 'red-win', 'draw-win');
      if (b > r) {
        this.ui.resultHeadline.textContent = 'STADIUM FC VICTORY!';
        this.ui.resultHeadline.classList.add('blue-win');
        this.ui.resultSubline.textContent = 'Blue clinches the Floodlight Cup in thrilling fashion!';
      } else if (r > b) {
        this.ui.resultHeadline.textContent = 'CRIMSON XI VICTORY!';
        this.ui.resultHeadline.classList.add('red-win');
        this.ui.resultSubline.textContent = 'Red takes the win at full-time — ready for a rematch?';
      } else {
        this.ui.resultHeadline.textContent = 'FULL-TIME DRAW!';
        this.ui.resultHeadline.classList.add('draw-win');
        this.ui.resultSubline.textContent = 'Honors even after an intense 2-minute clash!';
      }

      // Compute possession %
      const totalPoss = Math.max(0.01, this.stats.possession.blue + this.stats.possession.red);
      const possBlue = Math.round((this.stats.possession.blue / totalPoss) * 100);
      const possRed = 100 - possBlue;

      const rows = [
        { label: 'POSSESSION', b: possBlue, r: possRed, suffix: '%' },
        { label: 'SHOTS',      b: this.stats.shots.blue, r: this.stats.shots.red, suffix: '' },
        { label: 'ON TARGET',  b: this.stats.onTarget.blue, r: this.stats.onTarget.red, suffix: '' },
        { label: 'SAVES',      b: this.stats.saves.blue, r: this.stats.saves.red, suffix: '' },
        { label: 'TACKLES',    b: this.stats.tackles.blue, r: this.stats.tackles.red, suffix: '' },
      ];

      this.ui.ftStatsPanel.innerHTML = '';
      rows.forEach((row) => {
        const sum = Math.max(1, row.b + row.r);
        const bPct = Math.round((row.b / sum) * 100);
        const rPct = Math.round((row.r / sum) * 100);
        const el = document.createElement('div');
        el.className = 'stat-row';
        el.innerHTML = `
          <span class="stat-val blue">${row.b}${row.suffix}</span>
          <div class="stat-bar-track blue-track"><div class="stat-bar-fill-blue" style="width:${bPct}%"></div></div>
          <span class="stat-label">${row.label}</span>
          <div class="stat-bar-track"><div class="stat-bar-fill-red" style="width:${rPct}%"></div></div>
          <span class="stat-val red">${row.r}${row.suffix}</span>
        `;
        this.ui.ftStatsPanel.appendChild(el);
      });

      // Player of the Match calculation
      const tally = new Map();
      this.stats.goalsLog.forEach((g) => {
        const key = `${g.team}|#${g.num} ${g.name}`;
        tally.set(key, (tally.get(key) || 0) + 1);
      });
      let bestLabel = '#9 A. VANCE — MATCH CAPTAIN';
      let bestCount = 0;
      for (const [key, cnt] of tally.entries()) {
        if (cnt > bestCount) {
          bestCount = cnt;
          const label = key.split('|')[1];
          bestLabel = `${label} — ${cnt} ${cnt === 1 ? 'GOAL' : 'GOALS'}`;
        }
      }
      if (bestCount === 0) {
        bestLabel = this.stats.saves.blue >= this.stats.saves.red
          ? '#1 M. KERR — CLEAN SHEET KEEPER'
          : '#1 R. VOLK — SHOT STOPPER';
      }
      this.ui.ftMvpName.textContent = bestLabel;
    }

    syncOverlays() {
      const showHud = this.state !== 'menu';
      this.ui.scoreboard.classList.toggle('hud-hidden', !showHud);
      this.ui.controlsBar.classList.toggle('hud-hidden', this.state !== 'playing');
      this.ui.menuOverlay.classList.toggle('overlay-hidden', this.state !== 'menu');
      this.ui.kickoffOverlay.classList.toggle('overlay-hidden', this.state !== 'kickoff');
      this.ui.goalOverlay.classList.toggle('overlay-hidden', this.state !== 'goal');
      this.ui.fulltimeOverlay.classList.toggle('overlay-hidden', this.state !== 'fulltime');
      if (this.toastTimer <= 0) {
        this.ui.eventToast.classList.add('hud-hidden');
      }
    }

    updateScoreboardDOM() {
      this.ui.scoreBlue.textContent = String(this.score.blue);
      this.ui.scoreRed.textContent = String(this.score.red);
      this.ui.clock.textContent = formatClock(this.matchTime);
      this.ui.clock.classList.toggle('urgent', this.matchTime <= 15 && this.state === 'playing');
      this.ui.period.textContent = this.state === 'fulltime' ? 'FULL TIME' : 'MATCH';
    }

    showToast(text, duration = 1.6) {
      this.ui.eventToast.textContent = text;
      this.ui.eventToast.classList.remove('hud-hidden');
      this.toastTimer = duration;
    }

    updateActivePlayerLabel() {
      const p = this.getActiveBluePlayer();
      if (p) {
        this.ui.activePlayerName.textContent = `#${p.num} ${p.name}`;
      }
    }

    getActiveBluePlayer() {
      return this.players.find((p) => p.id === this.activeBlueId) || this.players.find((p) => p.team === 'blue' && p.role !== 'GK');
    }

    switchToNearestBluePlayer(excludeCurrent) {
      const candidates = this.players.filter((p) => p.team === 'blue' && p.role !== 'GK');
      let best = null;
      let bestDist = Infinity;
      for (const p of candidates) {
        if (excludeCurrent && p.id === this.activeBlueId) continue;
        const d = dist(p.x, p.y, this.ball.x, this.ball.y);
        if (d < bestDist) {
          bestDist = d;
          best = p;
        }
      }
      if (best) {
        this.activeBlueId = best.id;
        this.updateActivePlayerLabel();
      }
    }

    // =========================================================================
    // 8. GAMEPLAY ACTIONS: PASS, SHOOT, TACKLE
    // =========================================================================
    findPassTarget(passer, aimAngle) {
      let best = null;
      let bestScore = Infinity;
      for (const p of this.players) {
        if (p.team !== passer.team || p === passer || p.role === 'GK') continue;
        const d = dist(passer.x, passer.y, p.x, p.y);
        if (d < 45 || d > 540) continue;
        const ang = Math.atan2(p.y - passer.y, p.x - passer.x);
        const diff = Math.abs(angleDiff(aimAngle, ang));
        if (diff > 0.68) continue; // ~39 deg cone
        const score = diff * 260 + d * 0.45;
        if (score < bestScore) {
          bestScore = score;
          best = p;
        }
      }
      return best;
    }

    executePlayerKick(player, charge01) {
      const isPowerShot = charge01 >= 0.24;
      let angle = player.facing;

      if (!isPowerShot) {
        // Quick tap: smart pass to aligned teammate if available
        const target = this.findPassTarget(player, angle);
        if (target) {
          const leadX = target.x + target.vx * 0.24;
          const leadY = target.y + target.vy * 0.24;
          angle = Math.atan2(leadY - player.y, leadX - player.x);
          const d = dist(player.x, player.y, leadX, leadY);
          const passSpeed = clamp(390 + d * 0.65, 420, 680);
          this.kickBall(player, angle, passSpeed, 65, false);
          return;
        }
      }

      // Shot! Subtle gentle assist toward opponent goal if aiming generally toward it
      const oppGoalX = player.team === 'blue' ? PITCH.right : PITCH.left;
      const toGoalCenter = Math.atan2(PITCH.centerY - player.y, oppGoalX - player.x);
      if (Math.abs(angleDiff(angle, toGoalCenter)) < 0.55) {
        // Nudge slightly inside frame if near posts
        const aimY = player.y + Math.sin(angle) * Math.abs(oppGoalX - player.x);
        const clampedY = clamp(aimY, PITCH.goalTop + 14, PITCH.goalBottom - 14);
        const assistedAngle = Math.atan2(clampedY - player.y, oppGoalX - player.x);
        angle = angle + angleDiff(angle, assistedAngle) * 0.32;
      }

      const power = clamp(charge01, 0.2, 1.0);
      const speed = 510 + power * 430;
      const lift = 80 + power * 180;
      this.kickBall(player, angle, speed, lift, true);
    }

    kickBall(player, angle, speed, vz, isShot) {
      const b = this.ball;
      b.owner = null;
      b.x = player.x + Math.cos(angle) * (player.radius + b.radius + 3);
      b.y = player.y + Math.sin(angle) * (player.radius + b.radius + 3);
      b.vx = Math.cos(angle) * speed;
      b.vy = Math.sin(angle) * speed;
      b.vz = vz;
      b.spin = (Math.random() - 0.5) * 14;
      b.lastTouchTeam = player.team;
      b.lastTouchPlayer = player;
      b.shotSpeedKmh = Math.round(speed * 0.125);
      player.kickCooldown = 0.24;
      player.facing = angle;

      // Track shot stats if directed toward opponent's goal
      const oppGoalX = player.team === 'blue' ? PITCH.right : PITCH.left;
      const headingTowardGoal = player.team === 'blue' ? b.vx > 180 : b.vx < -180;
      if (isShot && headingTowardGoal) {
        this.stats.shots[player.team] += 1;
        b.shotTracked = true;
        b.shotTeam = player.team;
        // Project Y at goal line to check if on target
        const tGoal = (oppGoalX - b.x) / b.vx;
        if (tGoal > 0 && tGoal < 2.2) {
          const projY = b.y + b.vy * tGoal;
          if (projY >= PITCH.goalTop - 6 && projY <= PITCH.goalBottom + 6) {
            this.stats.onTarget[player.team] += 1;
          }
        }
      } else {
        b.shotTracked = false;
      }

      const power01 = clamp((speed - 360) / 560, 0.2, 1);
      this.sound.playKick(power01);
      this.spawnKickParticles(b.x, b.y, angle, power01);
      if (power01 > 0.68) {
        this.screenShake = Math.max(this.screenShake, 4.5);
        this.rings.push({ x: b.x, y: b.y, r: 8, maxR: 38, alpha: 0.85, color: '#ffe599' });
      }
    }

    performTackle(player) {
      const ang = Math.atan2(this.ball.y - player.y, this.ball.x - player.x);
      player.facing = ang;
      player.tackleTimer = 0.28;
      player.vx = Math.cos(ang) * 380;
      player.vy = Math.sin(ang) * 380;
      this.spawnGrassBurst(player.x, player.y, 7);
      this.sound.playKick(0.25);

      // Immediate steal check if very close
      const d = dist(player.x, player.y, this.ball.x, this.ball.y);
      if (d < 46 && this.ball.z < 22) {
        if (this.ball.owner && this.ball.owner.team !== player.team) {
          this.ball.owner.stunTimer = 0.55;
          this.stats.tackles[player.team] += 1;
          this.showToast(`CLEAN TACKLE BY #${player.num} ${player.name}`, 1.2);
        }
        this.ball.owner = player;
        this.ball.lastTouchTeam = player.team;
        this.ball.lastTouchPlayer = player;
        this.ball.vx = player.vx * 0.4;
        this.ball.vy = player.vy * 0.4;
      }
    }

    // =========================================================================
    // 9. PHYSICS & AI UPDATE LOOP
    // =========================================================================
    update(dt) {
      this.time += dt;

      if (this.toastTimer > 0) {
        this.toastTimer -= dt;
        if (this.toastTimer <= 0) {
          this.ui.eventToast.classList.add('hud-hidden');
        }
      }

      if (this.screenShake > 0) {
        this.screenShake = Math.max(0, this.screenShake - dt * 28);
      }

      if (this.goalFlash > 0) {
        this.goalFlash = Math.max(0, this.goalFlash - dt * 0.42);
      }

      // Spring-damper physics for goal nets
      ['left', 'right'].forEach((side) => {
        const net = this.nets[side];
        const springK = 85;
        const damp = 6.5;
        const acc = -springK * net.bulge - damp * net.vel;
        net.vel += acc * dt;
        net.bulge += net.vel * dt;
      });

      this.updateParticles(dt);

      if (this.stagedFreeze) {
        return;
      }

      if (this.state === 'menu') {
        this.updateMenuAmbient(dt);
        return;
      }

      if (this.state === 'kickoff') {
        this.kickoffTimer -= dt;
        const digit = Math.ceil(this.kickoffTimer / 0.72);
        if (digit !== this.lastCountdownDigit && digit >= 1 && digit <= 3) {
          this.lastCountdownDigit = digit;
          this.ui.kickoffNum.textContent = String(digit);
          this.sound.playCountdown(false);
        }
        if (this.kickoffTimer <= 0) {
          this.state = 'playing';
          this.syncOverlays();
          this.sound.playWhistle('kickoff');
          this.showToast('KICK OFF! PLAY ON!', 1.3);
        }
        return;
      }

      if (this.state === 'goal') {
        this.updateGoalCelebration(dt);
        return;
      }

      if (this.state === 'fulltime') {
        return;
      }

      // === STATE: PLAYING ===
      this.matchTime = Math.max(0, this.matchTime - dt);
      this.updateScoreboardDOM();

      if (this.matchTime <= 0) {
        this.triggerFullTime();
        return;
      }

      // Possession stat tracking
      if (this.ball.owner) {
        this.stats.possession[this.ball.owner.team] += dt;
      } else if (this.ball.lastTouchTeam) {
        this.stats.possession[this.ball.lastTouchTeam] += dt * 0.35;
      }

      // Charge shot bar while Space is held by active owner
      const activeBlue = this.getActiveBluePlayer();
      if (this.spaceHeld && activeBlue && this.ball.owner === activeBlue) {
        this.shotCharge = Math.min(1, this.shotCharge + dt * 1.45);
      } else if (this.spaceHeld && this.spaceWasOwner && (!activeBlue || this.ball.owner !== activeBlue)) {
        this.spaceHeld = false;
        this.shotCharge = 0;
        this.spaceWasOwner = false;
      }

      this.updatePlayers(dt);
      this.resolvePlayerSeparations();
      this.updateBall(dt);
    }

    updateMenuAmbient(dt) {
      // Gentle warm-up movement on the pitch behind the menu card
      for (const p of this.players) {
        const wobX = Math.sin(this.time * 1.1 + p.idx * 1.4) * 14;
        const wobY = Math.cos(this.time * 0.9 + p.idx * 1.9) * 10;
        const tx = p.homeX + wobX;
        const ty = p.homeY + wobY;
        const dx = tx - p.x;
        const dy = ty - p.y;
        p.x += dx * dt * 2.2;
        p.y += dy * dt * 2.2;
        p.stridePhase += dt * 4.2;
        p.facing = Math.atan2(PITCH.centerY - p.y, PITCH.centerX - p.x);
      }
      this.ball.rot += dt * 1.1;
    }

    updateGoalCelebration(dt) {
      this.goalTimer -= dt;
      // Keep ball settling inside the net
      this.ball.x += this.ball.vx * dt;
      this.ball.y += this.ball.vy * dt;
      this.ball.vx *= Math.pow(0.06, dt);
      this.ball.vy *= Math.pow(0.06, dt);
      this.ball.z = Math.max(0, this.ball.z + this.ball.vz * dt);
      this.ball.vz -= 680 * dt;
      if (this.ball.z === 0 && Math.abs(this.ball.vz) > 25) {
        this.ball.vz = -this.ball.vz * 0.45;
      }

      // Clamp ball inside goal net
      if (this.goalFlashTeam === 'blue') {
        this.ball.x = clamp(this.ball.x, PITCH.right + 10, PITCH.right + PITCH.goalDepth - 10);
      } else {
        this.ball.x = clamp(this.ball.x, PITCH.left - PITCH.goalDepth + 10, PITCH.left - 10);
      }
      this.ball.y = clamp(this.ball.y, PITCH.goalTop + 12, PITCH.goalBottom - 12);

      // Scoring team sprints in jubilant celebration
      const rallyX = this.goalFlashTeam === 'blue' ? PITCH.right - 130 : PITCH.left + 130;
      const rallyY = PITCH.centerY;
      for (const p of this.players) {
        if (p.team === this.goalFlashTeam && p.role !== 'GK') {
          const ang = Math.atan2(rallyY + p.celebrateOffset * 120 - p.y, rallyX - p.x);
          const d = dist(p.x, p.y, rallyX, rallyY + p.celebrateOffset * 120);
          if (d > 24) {
            p.x += Math.cos(ang) * 140 * dt;
            p.y += Math.sin(ang) * 140 * dt;
            p.facing = ang;
            p.stridePhase += dt * 13;
          }
        }
      }

      // Extra confetti sprinkles during first half of celebration
      if (this.goalTimer > 1.4 && Math.random() < 0.45) {
        const meta = TEAM_META[this.goalFlashTeam];
        this.particles.push({
          x: PITCH.left + Math.random() * PITCH.width,
          y: PITCH.top - 8,
          vx: (Math.random() - 0.5) * 90,
          vy: 70 + Math.random() * 110,
          size: 4 + Math.random() * 4,
          color: Math.random() < 0.5 ? meta.glow : (Math.random() < 0.5 ? '#ffd166' : '#ffffff'),
          life: 1.5,
          maxLife: 1.5,
          kind: 'confetti',
          rot: Math.random() * Math.PI * 2,
          vrot: (Math.random() - 0.5) * 10,
        });
      }

      if (this.goalTimer <= 0) {
        if (this.matchTime <= 0.05) {
          this.triggerFullTime();
        } else {
          const concedingTeam = this.goalFlashTeam === 'blue' ? 'red' : 'blue';
          this.beginKickoff(concedingTeam, `${TEAM_META[concedingTeam].name} KICKOFF`);
        }
      }
    }

    updatePlayers(dt) {
      const diff = DIFFICULTIES[this.difficulty] || DIFFICULTIES.pro;

      // Determine closest pressing defender per team
      const pressers = {
        blue: this.findClosestOutfield('blue', this.ball.x, this.ball.y),
        red: this.findClosestOutfield('red', this.ball.x, this.ball.y),
      };

      for (const p of this.players) {
        if (p.kickCooldown > 0) p.kickCooldown = Math.max(0, p.kickCooldown - dt);
        if (p.stunTimer > 0) p.stunTimer = Math.max(0, p.stunTimer - dt);
        if (p.tackleTimer > 0) p.tackleTimer = Math.max(0, p.tackleTimer - dt);
        if (p.diveTimer > 0) p.diveTimer = Math.max(0, p.diveTimer - dt);
        if (p.aiDecisionCooldown > 0) p.aiDecisionCooldown = Math.max(0, p.aiDecisionCooldown - dt);

        if (p.id === this.activeBlueId) {
          this.updateHumanPlayer(p, dt);
        } else if (p.role === 'GK') {
          this.updateGoalkeeperAI(p, dt, diff);
        } else {
          this.updateOutfieldAI(p, dt, diff, pressers[p.team] === p);
        }

        // Integrate velocity & clamp to pitch
        p.x += p.vx * dt;
        p.y += p.vy * dt;

        const pad = p.radius + 2;
        if (p.role === 'GK') {
          p.x = clamp(p.x, PITCH.left + 8, PITCH.right - 8);
          p.y = clamp(p.y, PITCH.top + pad, PITCH.bottom - pad);
        } else {
          p.x = clamp(p.x, PITCH.left + pad, PITCH.right - pad);
          p.y = clamp(p.y, PITCH.top + pad, PITCH.bottom - pad);
        }

        const speed = Math.hypot(p.vx, p.vy);
        if (speed > 18) {
          p.stridePhase += dt * (speed * 0.062);
          if (p.tackleTimer <= 0 && p.diveTimer <= 0) {
            const targetAng = Math.atan2(p.vy, p.vx);
            p.facing += angleDiff(p.facing, targetAng) * Math.min(1, dt * 16);
          }
        }
      }
    }

    updateHumanPlayer(p, dt) {
      if (p.tackleTimer > 0) {
        p.vx *= Math.pow(0.18, dt);
        p.vy *= Math.pow(0.18, dt);
        return;
      }

      let ix = 0;
      let iy = 0;
      if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) iy -= 1;
      if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) iy += 1;
      if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) ix -= 1;
      if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) ix += 1;

      const mag = Math.hypot(ix, iy);
      if (mag > 0) {
        ix /= mag;
        iy /= mag;
      }

      const wantSprint = (this.keys.has('ShiftLeft') || this.keys.has('ShiftRight')) && mag > 0 && p.stamina > 0.08;
      const baseSpeed = this.ball.owner === p ? 236 : 254;
      const maxSpeed = wantSprint ? baseSpeed * 1.32 : baseSpeed;

      if (wantSprint) {
        p.stamina = Math.max(0, p.stamina - dt * 0.38);
        if (Math.random() < 0.25) {
          this.spawnGrassBurst(p.x - ix * 10, p.y - iy * 10, 1);
        }
      } else {
        p.stamina = Math.min(1, p.stamina + dt * 0.24);
      }

      const slowFactor = p.stunTimer > 0 ? 0.55 : 1.0;
      const targetVx = ix * maxSpeed * slowFactor;
      const targetVy = iy * maxSpeed * slowFactor;
      const accel = mag > 0 ? 14 : 11;
      p.vx = lerp(p.vx, targetVx, Math.min(1, dt * accel));
      p.vy = lerp(p.vy, targetVy, Math.min(1, dt * accel));
    }

    updateGoalkeeperAI(p, dt, diff) {
      const isBlue = p.team === 'blue';
      const goalX = isBlue ? PITCH.left + 22 : PITCH.right - 22;
      const b = this.ball;

      // If goalkeeper owns the ball, clear / pass it upfield cleanly
      if (b.owner === p) {
        p.aiHoldTimer += dt;
        p.vx *= Math.pow(0.08, dt);
        p.vy *= Math.pow(0.08, dt);
        p.facing = isBlue ? 0 : Math.PI;
        if (p.aiHoldTimer > 0.48) {
          // Find an open outfield teammate
          const mates = this.players.filter((m) => m.team === p.team && m.role !== 'GK');
          mates.sort((a, c) => (isBlue ? c.x - a.x : a.x - c.x));
          const target = mates[Math.min(1, mates.length - 1)] || mates[0];
          const ang = target
            ? Math.atan2(target.y - p.y, target.x - p.x) + (Math.random() - 0.5) * 0.14
            : (isBlue ? 0 : Math.PI) + (Math.random() - 0.5) * 0.4;
          this.kickBall(p, ang, 640, 145, false);
          p.aiHoldTimer = 0;
        }
        return;
      }

      p.aiHoldTimer = 0;

      // Dive intercept check for fast incoming shots
      const incoming = isBlue ? b.vx < -240 : b.vx > 240;
      const distToGoalX = Math.abs(b.x - goalX);
      if (incoming && distToGoalX < 250 && p.diveTimer <= 0) {
        const tHit = (goalX - b.x) / b.vx;
        if (tHit > 0.04 && tHit < 0.65) {
          const predY = b.y + b.vy * tHit;
          if (predY >= PITCH.goalTop - 16 && predY <= PITCH.goalBottom + 16) {
            const dy = predY - p.y;
            if (Math.abs(dy) > 22 && Math.abs(dy) < 95) {
              p.diveTimer = 0.34;
              p.diveDirY = Math.sign(dy);
              p.vx = 0;
              p.vy = p.diveDirY * 320 * diff.gkSpeed;
              return;
            }
          }
        }
      }

      if (p.diveTimer > 0) {
        p.vy *= Math.pow(0.25, dt);
        return;
      }

      // Track ball Y along the goal mouth & step slightly out to cut angle
      const targetY = clamp(b.y, PITCH.goalTop + 20, PITCH.goalBottom - 20);
      const ballNearBox = isBlue ? b.x < PITCH.left + 280 : b.x > PITCH.right - 280;
      const stepOut = ballNearBox ? (isBlue ? 18 : -18) : 0;
      const targetX = goalX + stepOut;

      // If loose ball is right inside 6-yard box, rush it!
      const looseInBox = !b.owner && Math.abs(b.x - goalX) < 92 && Math.abs(b.y - PITCH.centerY) < 110;
      const gx = looseInBox ? b.x : targetX;
      const gy = looseInBox ? b.y : targetY;

      const dx = gx - p.x;
      const dy = gy - p.y;
      const d = Math.hypot(dx, dy);
      const gkMax = 215 * diff.gkSpeed;
      if (d > 4) {
        const spd = Math.min(gkMax, d * 5.2);
        p.vx = lerp(p.vx, (dx / d) * spd, Math.min(1, dt * 11));
        p.vy = lerp(p.vy, (dy / d) * spd, Math.min(1, dt * 11));
      } else {
        p.vx *= 0.85;
        p.vy *= 0.85;
      }
      p.facing = Math.atan2(b.y - p.y, b.x - p.x);
    }

    updateOutfieldAI(p, dt, diff, isPresser) {
      const b = this.ball;
      const isBlue = p.team === 'blue';
      const oppGoalX = isBlue ? PITCH.right : PITCH.left;
      const ownGoalX = isBlue ? PITCH.left : PITCH.right;
      const speedMul = isBlue ? 0.96 : diff.aiSpeed;

      // === CASE 1: THIS AI PLAYER HAS THE BALL ===
      if (b.owner === p) {
        p.aiHoldTimer += dt;
        const dGoal = dist(p.x, p.y, oppGoalX, PITCH.centerY);

        // Shoot when inside attacking range!
        const shootRange = isBlue ? 330 : 350;
        if (dGoal < shootRange && p.aiHoldTimer > 0.28 && p.aiDecisionCooldown <= 0) {
          // Pick corner away from opponent GK
          const oppGk = this.players.find((o) => o.team !== p.team && o.role === 'GK');
          const aimTop = oppGk ? oppGk.y > PITCH.centerY : Math.random() < 0.5;
          const targetY = aimTop ? PITCH.goalTop + 26 : PITCH.goalBottom - 26;
          const ang = Math.atan2(targetY - p.y, oppGoalX - p.x) + (Math.random() - 0.5) * diff.shotErr;
          const shotPower = 660 + Math.random() * 210;
          this.kickBall(p, ang, shotPower, 130 + Math.random() * 90, true);
          p.aiHoldTimer = 0;
          p.aiDecisionCooldown = 0.55;
          return;
        }

        // Check if pressured by an opponent -> pass to open teammate!
        const nearestOpp = this.findNearestOpponent(p);
        const oppDist = nearestOpp ? dist(p.x, p.y, nearestOpp.x, nearestOpp.y) : 999;

        if ((oppDist < 72 || p.aiHoldTimer > 1.35) && p.aiDecisionCooldown <= 0) {
          // Blue AI teammates love passing to the human player if open!
          let bestMate = null;
          let bestVal = -Infinity;
          for (const m of this.players) {
            if (m.team !== p.team || m === p || m.role === 'GK') continue;
            const forwardGain = isBlue ? (m.x - p.x) : (p.x - m.x);
            const md = dist(p.x, p.y, m.x, m.y);
            if (md < 80 || md > 460) continue;
            const humanBonus = (isBlue && m.id === this.activeBlueId) ? 140 : 0;
            const val = forwardGain + humanBonus - md * 0.25;
            if (val > bestVal) {
              bestVal = val;
              bestMate = m;
            }
          }
          if (bestMate && bestVal > -35) {
            const leadX = bestMate.x + bestMate.vx * 0.22;
            const leadY = bestMate.y + bestMate.vy * 0.22;
            const ang = Math.atan2(leadY - p.y, leadX - p.x);
            const spd = clamp(420 + dist(p.x, p.y, leadX, leadY) * 0.6, 440, 650);
            this.kickBall(p, ang, spd, 55, false);
            p.aiHoldTimer = 0;
            p.aiDecisionCooldown = 0.6;
            return;
          }
        }

        // Otherwise dribble toward opponent goal while steering around close defender
        let dirX = oppGoalX - p.x;
        let dirY = (PITCH.centerY + (p.idx % 2 === 0 ? -42 : 42)) - p.y;
        const dm = Math.hypot(dirX, dirY) || 1;
        dirX /= dm;
        dirY /= dm;

        if (nearestOpp && oppDist < 110) {
          const awayX = p.x - nearestOpp.x;
          const awayY = p.y - nearestOpp.y;
          const am = Math.hypot(awayX, awayY) || 1;
          dirX += (awayX / am) * 0.65;
          dirY += (awayY / am) * 0.85;
          const nm = Math.hypot(dirX, dirY) || 1;
          dirX /= nm;
          dirY /= nm;
        }

        const spd = 222 * speedMul;
        p.vx = lerp(p.vx, dirX * spd, Math.min(1, dt * 10));
        p.vy = lerp(p.vy, dirY * spd, Math.min(1, dt * 10));
        return;
      }

      p.aiHoldTimer = 0;

      // === CASE 2: PRESSING BALL / CHASING LOOSE BALL ===
      const teamHasBall = b.owner && b.owner.team === p.team;
      let tx = p.homeX;
      let ty = p.homeY;
      let targetSpeed = 218 * speedMul;

      if (!teamHasBall && isPresser) {
        // Intercept predicted ball position
        tx = clamp(b.x + b.vx * 0.16, PITCH.left + 22, PITCH.right - 22);
        ty = clamp(b.y + b.vy * 0.16, PITCH.top + 22, PITCH.bottom - 22);
        targetSpeed = 248 * speedMul;

        // Occasional clean tackle attempt by Red AI when close to human carrier
        if (!isBlue && b.owner && b.owner.team === 'blue' && p.tackleTimer <= 0 && p.stunTimer <= 0) {
          const d = dist(p.x, p.y, b.x, b.y);
          if (d < 46 && Math.random() < dt * 2.2 * diff.aiReact) {
            this.performTackle(p);
            return;
          }
        }
      } else {
        // Dynamic tactical positioning based on ball position
        const ballNormX = (b.x - PITCH.left) / PITCH.width;
        const shiftX = (ballNormX - 0.5) * (p.role === 'DEF' ? 230 : 320);
        const attackPush = teamHasBall ? (isBlue ? 125 : -125) : (isBlue ? -55 : 55);
        tx = clamp(p.homeX + shiftX + attackPush, PITCH.left + 72, PITCH.right - 72);

        const ballOffsetY = (b.y - PITCH.centerY) * 0.38;
        ty = clamp(p.homeY + ballOffsetY, PITCH.top + 48, PITCH.bottom - 48);

        // Keep defenders between ball and own goal when defending
        if (!teamHasBall && p.role === 'DEF') {
          tx = lerp(tx, ownGoalX + (isBlue ? 140 : -140), 0.35);
        }
      }

      const dx = tx - p.x;
      const dy = ty - p.y;
      const d = Math.hypot(dx, dy);
      if (d > 8) {
        const spd = Math.min(targetSpeed, d * 4.5) * (p.stunTimer > 0 ? 0.55 : 1);
        p.vx = lerp(p.vx, (dx / d) * spd, Math.min(1, dt * 9.5));
        p.vy = lerp(p.vy, (dy / d) * spd, Math.min(1, dt * 9.5));
      } else {
        p.vx *= Math.pow(0.08, dt);
        p.vy *= Math.pow(0.08, dt);
        p.facing = Math.atan2(b.y - p.y, b.x - p.x);
      }
    }

    findClosestOutfield(team, x, y) {
      let best = null;
      let bestD = Infinity;
      for (const p of this.players) {
        if (p.team !== team || p.role === 'GK') continue;
        const d = dist(p.x, p.y, x, y);
        if (d < bestD) {
          bestD = d;
          best = p;
        }
      }
      return best;
    }

    findNearestOpponent(player) {
      let best = null;
      let bestD = Infinity;
      for (const p of this.players) {
        if (p.team === player.team) continue;
        const d = dist(p.x, p.y, player.x, player.y);
        if (d < bestD) {
          bestD = d;
          best = p;
        }
      }
      return best;
    }

    resolvePlayerSeparations() {
      for (let i = 0; i < this.players.length; i++) {
        for (let j = i + 1; j < this.players.length; j++) {
          const a = this.players[i];
          const b = this.players[j];
          const dx = b.x - a.x;
          const dy = b.y - a.y;
          const d = Math.hypot(dx, dy);
          const minD = a.radius + b.radius - 1;
          if (d > 0.001 && d < minD) {
            const overlap = (minD - d) * 0.5;
            const nx = dx / d;
            const ny = dy / d;
            a.x -= nx * overlap;
            a.y -= ny * overlap;
            b.x += nx * overlap;
            b.y += ny * overlap;
          }
        }
      }
    }

    updateBall(dt) {
      const b = this.ball;

      if (b.owner) {
        const o = b.owner;
        // Position ball just ahead of dribbling player with realistic stride bob
        const dribbleOffset = o.radius + b.radius + 2 + Math.sin(o.stridePhase * 2) * 1.6;
        const tx = o.x + Math.cos(o.facing) * dribbleOffset;
        const ty = o.y + Math.sin(o.facing) * dribbleOffset;
        b.x = lerp(b.x, tx, Math.min(1, dt * 26));
        b.y = lerp(b.y, ty, Math.min(1, dt * 26));
        b.vx = o.vx;
        b.vy = o.vy;
        b.z = Math.max(0, b.z * 0.7);
        b.vz = 0;
        b.rot += Math.hypot(o.vx, o.vy) * dt * 0.09;
        b.trail.length = 0;

        // Check if an opponent steals/intercepts the ball
        for (const p of this.players) {
          if (p === o || p.team === o.team || p.stunTimer > 0 || p.kickCooldown > 0) continue;
          const d = dist(p.x, p.y, b.x, b.y);
          const stealR = p.role === 'GK' ? 28 : (p.tackleTimer > 0 ? 32 : 21);
          if (d < stealR) {
            o.stunTimer = 0.45;
            b.owner = p;
            b.lastTouchTeam = p.team;
            b.lastTouchPlayer = p;
            this.stats.tackles[p.team] += 1;
            this.sound.playKick(0.24);
            this.spawnGrassBurst(b.x, b.y, 5);
            if (p.team === 'blue' && p.role !== 'GK') {
              this.activeBlueId = p.id;
              this.updateActivePlayerLabel();
            }
            break;
          }
        }
      } else {
        // Free ball flight & ground rolling physics
        b.x += b.vx * dt;
        b.y += b.vy * dt;
        b.z += b.vz * dt;

        if (b.z > 0 || b.vz > 0) {
          b.vz -= 680 * dt;
          if (b.z <= 0) {
            b.z = 0;
            if (Math.abs(b.vz) > 45) {
              b.vz = -b.vz * 0.56;
              this.spawnGrassBurst(b.x, b.y, 3);
            } else {
              b.vz = 0;
            }
          }
        }

        const drag = b.z > 1 ? 0.65 : 0.36;
        b.vx *= Math.pow(drag, dt);
        b.vy *= Math.pow(drag, dt);

        const spd = Math.hypot(b.vx, b.vy);
        b.rot += spd * dt * 0.085 + b.spin * dt;
        b.spin *= Math.pow(0.4, dt);

        // Motion trail for fast kicks
        if (spd > 360) {
          b.trail.push({ x: b.x, y: b.y - b.z * 0.45, alpha: 0.72 });
          if (b.trail.length > 14) b.trail.shift();
        } else if (b.trail.length > 0) {
          b.trail.shift();
        }

        // Player ball pickup / goalkeeper save collision
        if (b.z < 28) {
          for (const p of this.players) {
            if (p.kickCooldown > 0 || p.stunTimer > 0) continue;
            const d = dist(p.x, p.y, b.x, b.y);
            const catchR = p.role === 'GK' ? (p.diveTimer > 0 ? 31 : 25) : p.radius + b.radius + 3;
            if (d < catchR) {
              // Goalkeeper blocking an opponent's fast shot!
              if (p.role === 'GK' && b.shotTracked && b.shotTeam !== p.team && spd > 280) {
                this.stats.saves[p.team] += 1;
                b.shotTracked = false;
                this.sound.playKick(0.55);
                this.sound.playCrowdCheer(0.45, 0.95);
                this.showToast(`SUPER SAVE BY #${p.num} ${p.name}!`, 1.4);
                this.rings.push({ x: b.x, y: b.y, r: 8, maxR: 34, alpha: 0.9, color: '#7ef9ff' });

                if (spd > 680) {
                  // Parry deflection away from goal!
                  const parryAng = (p.team === 'blue' ? 0 : Math.PI) + (Math.random() - 0.5) * 1.1;
                  b.vx = Math.cos(parryAng) * 340;
                  b.vy = Math.sin(parryAng) * 340;
                  b.vz = 95;
                  p.kickCooldown = 0.25;
                  break;
                }
              }

              // Take clean possession
              b.owner = p;
              b.lastTouchTeam = p.team;
              b.lastTouchPlayer = p;
              b.shotTracked = false;
              b.trail.length = 0;

              // Auto-switch control to Blue outfield teammate receiving pass
              if (p.team === 'blue' && p.role !== 'GK') {
                this.activeBlueId = p.id;
                this.updateActivePlayerLabel();
              }
              break;
            }
          }
        }
      }

      // === GOALPOST COLLISIONS (4 rigid circular posts) ===
      const posts = [
        { x: PITCH.left,  y: PITCH.goalTop },
        { x: PITCH.left,  y: PITCH.goalBottom },
        { x: PITCH.right, y: PITCH.goalTop },
        { x: PITCH.right, y: PITCH.goalBottom },
      ];
      for (const post of posts) {
        const dx = b.x - post.x;
        const dy = b.y - post.y;
        const d = Math.hypot(dx, dy);
        const minD = b.radius + PITCH.postRadius;
        if (d > 0.001 && d < minD) {
          const nx = dx / d;
          const ny = dy / d;
          b.x = post.x + nx * minD;
          b.y = post.y + ny * minD;
          const vn = b.vx * nx + b.vy * ny;
          if (vn < 0) {
            b.vx -= 1.82 * vn * nx;
            b.vy -= 1.82 * vn * ny;
            b.owner = null;
            if (Math.abs(vn) > 170) {
              this.sound.playPostClang();
              this.screenShake = Math.max(this.screenShake, 5.5);
              this.showToast('OFF THE WOODWORK!', 1.2);
              this.spawnPostSparks(post.x, post.y);
            }
          }
        }
      }

      // === TOUCHLINE & GOAL-LINE BOUNDARIES + GOAL DETECTION ===
      const inGoalMouthY = b.y > PITCH.goalTop + b.radius * 0.5 && b.y < PITCH.goalBottom - b.radius * 0.5;

      // Top & bottom touchlines
      if (b.y - b.radius < PITCH.top) {
        b.y = PITCH.top + b.radius;
        b.vy = Math.abs(b.vy) * 0.72;
        if (b.owner) b.owner.y = Math.max(b.owner.y, PITCH.top + b.owner.radius + 4);
      } else if (b.y + b.radius > PITCH.bottom) {
        b.y = PITCH.bottom - b.radius;
        b.vy = -Math.abs(b.vy) * 0.72;
        if (b.owner) b.owner.y = Math.min(b.owner.y, PITCH.bottom - b.owner.radius - 4);
      }

      // Left goal line (Blue defends -> Red scores!)
      if (b.x - b.radius < PITCH.left) {
        if (inGoalMouthY) {
          if (b.x < PITCH.left - b.radius * 0.45) {
            this.triggerGoal('red');
            return;
          }
        } else {
          b.x = PITCH.left + b.radius;
          b.vx = Math.abs(b.vx) * 0.72;
        }
      }

      // Right goal line (Red defends -> Blue scores!)
      if (b.x + b.radius > PITCH.right) {
        if (inGoalMouthY) {
          if (b.x > PITCH.right + b.radius * 0.45) {
            this.triggerGoal('blue');
            return;
          }
        } else {
          b.x = PITCH.right - b.radius;
          b.vx = -Math.abs(b.vx) * 0.72;
        }
      }
    }

    // =========================================================================
    // 10. PARTICLE EFFECTS
    // =========================================================================
    spawnGrassBurst(x, y, count) {
      for (let i = 0; i < count; i++) {
        const ang = Math.random() * Math.PI * 2;
        const spd = 25 + Math.random() * 85;
        this.particles.push({
          x, y,
          vx: Math.cos(ang) * spd,
          vy: Math.sin(ang) * spd,
          size: 2.2 + Math.random() * 2.2,
          color: Math.random() < 0.5 ? '#58c973' : '#256b38',
          life: 0.32 + Math.random() * 0.25,
          maxLife: 0.55,
          kind: 'dot',
        });
      }
    }

    spawnKickParticles(x, y, angle, power01) {
      const count = Math.round(5 + power01 * 11);
      for (let i = 0; i < count; i++) {
        const spread = angle + Math.PI + (Math.random() - 0.5) * 1.25;
        const spd = 50 + Math.random() * 145 * power01;
        this.particles.push({
          x, y,
          vx: Math.cos(spread) * spd,
          vy: Math.sin(spread) * spd,
          size: 2 + Math.random() * 2.8,
          color: i % 3 === 0 ? '#fff2b2' : '#7ae582',
          life: 0.28 + Math.random() * 0.24,
          maxLife: 0.52,
          kind: 'dot',
        });
      }
    }

    spawnPostSparks(x, y) {
      this.rings.push({ x, y, r: 6, maxR: 42, alpha: 0.95, color: '#ffd166' });
      for (let i = 0; i < 16; i++) {
        const ang = Math.random() * Math.PI * 2;
        const spd = 85 + Math.random() * 180;
        this.particles.push({
          x, y,
          vx: Math.cos(ang) * spd,
          vy: Math.sin(ang) * spd,
          size: 2.4 + Math.random() * 2.2,
          color: i % 2 === 0 ? '#ffffff' : '#ffd166',
          life: 0.38 + Math.random() * 0.22,
          maxLife: 0.6,
          kind: 'dot',
        });
      }
    }

    spawnGoalCelebrationParticles(gx, gy, team) {
      const palette = team === 'blue'
        ? ['#2589ff', '#74c6ff', '#ffffff', '#ffd166', '#4be3ac']
        : ['#e63946', '#ff8592', '#ffffff', '#ffd166', '#ff9f43'];

      // Expanding goal shockwaves
      this.rings.push({ x: gx, y: gy, r: 12, maxR: 155, alpha: 0.95, color: palette[1] });
      this.rings.push({ x: gx, y: gy, r: 6, maxR: 98, alpha: 0.9, color: '#ffd166' });

      // Burst of sparks + confetti ribbons from the goal mouth
      const dirX = team === 'blue' ? -1 : 1;
      for (let i = 0; i < 78; i++) {
        const ang = Math.atan2((Math.random() - 0.5) * 1.9, dirX * (0.35 + Math.random()));
        const spd = 95 + Math.random() * 340;
        this.particles.push({
          x: gx + (Math.random() - 0.5) * 16,
          y: gy + (Math.random() - 0.5) * 70,
          vx: Math.cos(ang) * spd,
          vy: Math.sin(ang) * spd,
          size: 3.5 + Math.random() * 5,
          color: palette[i % palette.length],
          life: 1.3 + Math.random() * 1.2,
          maxLife: 2.5,
          kind: i % 3 === 0 ? 'dot' : 'confetti',
          rot: Math.random() * Math.PI * 2,
          vrot: (Math.random() - 0.5) * 11,
        });
      }
    }

    updateParticles(dt) {
      for (let i = this.particles.length - 1; i >= 0; i--) {
        const pt = this.particles[i];
        pt.life -= dt;
        if (pt.life <= 0) {
          this.particles.splice(i, 1);
          continue;
        }
        pt.x += pt.vx * dt;
        pt.y += pt.vy * dt;
        if (pt.kind === 'confetti') {
          pt.vx *= Math.pow(0.28, dt);
          pt.vy = pt.vy * Math.pow(0.45, dt) + 28 * dt;
          pt.rot += pt.vrot * dt;
        } else {
          pt.vx *= Math.pow(0.18, dt);
          pt.vy *= Math.pow(0.18, dt);
        }
      }

      for (let i = this.rings.length - 1; i >= 0; i--) {
        const rg = this.rings[i];
        rg.r += (rg.maxR - rg.r) * Math.min(1, dt * 8.5);
        rg.alpha -= dt * 1.75;
        if (rg.alpha <= 0) this.rings.splice(i, 1);
      }
    }

    // =========================================================================
    // 11. RENDERING PIPELINE
    // =========================================================================
    render() {
      const ctx = this.ctx;
      ctx.save();

      // Screen shake on big hits / goals
      if (this.screenShake > 0.2) {
        const sx = (Math.random() - 0.5) * this.screenShake;
        const sy = (Math.random() - 0.5) * this.screenShake;
        ctx.translate(sx, sy);
      }

      // 1. Static stadium bowl, LED boards, mowed striped turf & chalk lines
      ctx.drawImage(this.staticStadium, 0, 0);

      // 2. Animated Stadium Crowd Dots + Camera Flashes
      this.renderCrowd(ctx);

      // 3. Waving Corner Flags
      this.renderCornerFlags(ctx);

      // 4. Goal Mouth Floor Shadows (under players/ball)
      this.renderGoalBackFloors(ctx);

      // 5. Pass Target Indicator & Active Player Ground Rings
      if (this.state === 'playing' || this.state === 'kickoff') {
        this.renderTacticalIndicators(ctx);
      }

      // 6. Ball Motion Trail
      this.renderBallTrail(ctx);

      // 7. Impact Rings
      this.renderRings(ctx);

      // 8. Players (sorted by Y for clean top-down overlap)
      const sortedPlayers = [...this.players].sort((a, b) => a.y - b.y);
      for (const p of sortedPlayers) {
        this.renderPlayer(ctx, p);
      }

      // 9. Soccer Ball + Dynamic Height Shadow
      this.renderBall(ctx);

      // 10. Goal Nets, Posts & Crossbars (over ball inside goal!)
      this.renderGoalFrameAndNet(ctx, 'left');
      this.renderGoalFrameAndNet(ctx, 'right');

      // 11. Particles & Confetti
      this.renderParticles(ctx);

      // 12. Stadium Floodlight Volumetric Cones & Goal Strobe Flash
      this.renderFloodlightsAndAtmosphere(ctx);

      ctx.restore();
    }

    renderCrowd(ctx) {
      const excited = this.state === 'goal' || this.state === 'fulltime';
      for (let i = 0; i < this.crowd.length; i++) {
        const c = this.crowd[i];
        const amp = excited ? (c.teamBias === this.goalFlashTeam ? 4.2 : 2.2) : 1.0;
        const wave = Math.sin(this.time * (excited ? c.speed * 2.8 : c.speed) + c.phase + c.x * 0.012);
        const dy = wave * amp;

        ctx.fillStyle = c.color;
        ctx.beginPath();
        ctx.arc(c.x, c.y + dy, c.r, 0, Math.PI * 2);
        ctx.fill();

        // Occasional camera flash sparkle in the stands
        const flashCycle = (this.time * (excited ? 2.4 : 0.7) + c.flashSeed * 25) % 14;
        if (flashCycle < 0.12) {
          ctx.fillStyle = 'rgba(255, 255, 255, 0.92)';
          ctx.beginPath();
          ctx.arc(c.x, c.y + dy, c.r + 3.2, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }

    renderCornerFlags(ctx) {
      const corners = [
        { x: PITCH.left,  y: PITCH.top,    dir: -1 },
        { x: PITCH.right, y: PITCH.top,    dir: 1 },
        { x: PITCH.left,  y: PITCH.bottom, dir: -1 },
        { x: PITCH.right, y: PITCH.bottom, dir: 1 },
      ];
      corners.forEach((c, idx) => {
        const flutter = Math.sin(this.time * 6.5 + idx * 1.4) * 3;
        ctx.save();
        ctx.strokeStyle = '#eef5ff';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(c.x, c.y);
        ctx.lineTo(c.x + c.dir * 3, c.y - 16);
        ctx.stroke();

        ctx.fillStyle = idx % 2 === 0 ? '#ffd166' : '#ff5e6c';
        ctx.beginPath();
        ctx.moveTo(c.x + c.dir * 3, c.y - 16);
        ctx.lineTo(c.x + c.dir * 14, c.y - 12 + flutter);
        ctx.lineTo(c.x + c.dir * 3, c.y - 8);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      });
    }

    renderGoalBackFloors(ctx) {
      ctx.save();
      ctx.fillStyle = 'rgba(7, 24, 14, 0.56)';
      ctx.fillRect(PITCH.left - PITCH.goalDepth, PITCH.goalTop, PITCH.goalDepth, PITCH.goalHeight);
      ctx.fillRect(PITCH.right, PITCH.goalTop, PITCH.goalDepth, PITCH.goalHeight);
      ctx.restore();
    }

    renderGoalFrameAndNet(ctx, side) {
      const isLeft = side === 'left';
      const net = this.nets[side];
      const gxFront = isLeft ? PITCH.left : PITCH.right;
      const gxBackBase = isLeft ? PITCH.left - PITCH.goalDepth : PITCH.right + PITCH.goalDepth;
      const bulgeSign = isLeft ? -1 : 1;
      const bulgePx = clamp(net.bulge * 0.22, -10, 18);

      ctx.save();

      // Draw flexible back-net curve & mesh
      const rows = 9;
      const cols = 4;

      const backXAt = (y) => {
        const norm = clamp((y - PITCH.goalTop) / PITCH.goalHeight, 0, 1);
        const distFromImpact = Math.abs(y - net.impactY) / (PITCH.goalHeight * 0.65);
        const influence = Math.max(0, Math.cos(Math.min(1, distFromImpact) * Math.PI * 0.5));
        const endTaper = Math.sin(norm * Math.PI);
        return gxBackBase + bulgeSign * bulgePx * influence * endTaper;
      };

      // Net mesh grid
      ctx.strokeStyle = 'rgba(235, 246, 255, 0.42)';
      ctx.lineWidth = 1.15;

      // Horizontal net cords
      for (let r = 0; r <= rows; r++) {
        const y = PITCH.goalTop + (r / rows) * PITCH.goalHeight;
        ctx.beginPath();
        ctx.moveTo(gxFront, y);
        ctx.lineTo(backXAt(y), y);
        ctx.stroke();
      }

      // Vertical net cords (curving with bulge)
      for (let c = 1; c <= cols; c++) {
        const t = c / cols;
        ctx.beginPath();
        for (let r = 0; r <= rows; r++) {
          const y = PITCH.goalTop + (r / rows) * PITCH.goalHeight;
          const x = lerp(gxFront, backXAt(y), t);
          if (r === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();
      }

      // Outer rear stanchions (metallic frame)
      ctx.strokeStyle = 'rgba(220, 232, 244, 0.85)';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(gxFront, PITCH.goalTop);
      ctx.lineTo(gxBackBase, PITCH.goalTop);
      for (let r = 0; r <= rows; r++) {
        const y = PITCH.goalTop + (r / rows) * PITCH.goalHeight;
        ctx.lineTo(backXAt(y), y);
      }
      ctx.lineTo(gxFront, PITCH.goalBottom);
      ctx.stroke();

      // Thick glossy white crossbar & posts
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.moveTo(gxFront, PITCH.goalTop);
      ctx.lineTo(gxFront, PITCH.goalBottom);
      ctx.stroke();

      // Goalposts (top & bottom circles with subtle shadow)
      [PITCH.goalTop, PITCH.goalBottom].forEach((py) => {
        ctx.fillStyle = 'rgba(0, 0, 0, 0.35)';
        ctx.beginPath();
        ctx.arc(gxFront + 2, py + 3, PITCH.postRadius + 1, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(gxFront, py, PITCH.postRadius, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#a8bed4';
        ctx.lineWidth = 1.4;
        ctx.stroke();
      });

      ctx.restore();
    }

    renderTacticalIndicators(ctx) {
      const active = this.getActiveBluePlayer();
      if (!active) return;

      ctx.save();

      // Active player glowing selection ring
      const pulse = 1 + Math.sin(this.time * 7) * 0.07;
      ctx.strokeStyle = '#5ce1ff';
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.arc(active.x, active.y, (active.radius + 7) * pulse, 0, Math.PI * 2);
      ctx.stroke();

      // Directional aim chevron in front of active player
      const tipDist = active.radius + 17;
      const ax = active.x + Math.cos(active.facing) * tipDist;
      const ay = active.y + Math.sin(active.facing) * tipDist;
      ctx.fillStyle = '#ffd166';
      ctx.save();
      ctx.translate(ax, ay);
      ctx.rotate(active.facing);
      ctx.beginPath();
      ctx.moveTo(7, 0);
      ctx.lineTo(-4, -5);
      ctx.lineTo(-2, 0);
      ctx.lineTo(-4, 5);
      ctx.closePath();
      ctx.fill();
      ctx.restore();

      // Stamina thin arc under active player when sprinting/recovering
      if (active.stamina < 0.98) {
        ctx.strokeStyle = 'rgba(0, 0, 0, 0.5)';
        ctx.lineWidth = 3.5;
        ctx.beginPath();
        ctx.arc(active.x, active.y, active.radius + 12, Math.PI * 0.25, Math.PI * 0.75);
        ctx.stroke();

        ctx.strokeStyle = active.stamina > 0.3 ? '#4ef09c' : '#ff6b6b';
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.arc(
          active.x,
          active.y,
          active.radius + 12,
          Math.PI * 0.25,
          Math.PI * 0.25 + Math.PI * 0.5 * active.stamina
        );
        ctx.stroke();
      }

      // Shot power charge arc when charging Space
      if (this.shotCharge > 0.05 && this.ball.owner === active) {
        const chargeR = active.radius + 14;
        const startA = active.facing - 0.85;
        const endA = startA + 1.7 * this.shotCharge;
        ctx.strokeStyle = 'rgba(0, 0, 0, 0.55)';
        ctx.lineWidth = 6;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.arc(active.x, active.y, chargeR, startA, startA + 1.7);
        ctx.stroke();

        ctx.strokeStyle = this.shotCharge > 0.72 ? '#ff595e' : '#ffd166';
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.arc(active.x, active.y, chargeR, startA, endA);
        ctx.stroke();
      }

      // Subtle dashed pass target ring on aligned Blue teammate when active owns ball
      if (this.ball.owner === active) {
        const target = this.findPassTarget(active, active.facing);
        if (target) {
          ctx.setLineDash([5, 5]);
          ctx.strokeStyle = 'rgba(255, 226, 128, 0.78)';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(target.x, target.y, target.radius + 7, 0, Math.PI * 2);
          ctx.stroke();
          ctx.setLineDash([]);
        }
      }

      ctx.restore();
    }

    renderPlayer(ctx, p) {
      const meta = TEAM_META[p.team];
      const isGk = p.role === 'GK';
      const jerseyMain = isGk ? meta.gkPrimary : meta.primary;
      const jerseyDark = isGk ? meta.gkSecondary : meta.secondary;

      ctx.save();
      ctx.translate(p.x, p.y);

      // Ground drop shadow
      ctx.fillStyle = 'rgba(0, 0, 0, 0.34)';
      ctx.beginPath();
      ctx.ellipse(2, 6, p.radius * 0.98, p.radius * 0.72, 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.rotate(p.facing);

      // Animated striding boots
      const stride = Math.sin(p.stridePhase) * 6.5;
      ctx.fillStyle = '#11161f';
      ctx.beginPath();
      ctx.ellipse(stride, -7.2, 5.2, 3.1, 0, 0, Math.PI * 2);
      ctx.ellipse(-stride, 7.2, 5.2, 3.1, 0, 0, Math.PI * 2);
      ctx.fill();

      // Athletic shoulders & jersey torso
      const bodyGrad = ctx.createLinearGradient(-10, -14, 10, 14);
      bodyGrad.addColorStop(0, jerseyMain);
      bodyGrad.addColorStop(1, jerseyDark);
      ctx.fillStyle = bodyGrad;
      ctx.beginPath();
      ctx.ellipse(-1, 0, 10.5, 14.5, 0, 0, Math.PI * 2);
      ctx.fill();

      // Crisp jersey accent shoulder stripes & outline
      ctx.strokeStyle = meta.trim;
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(-2, -12.5);
      ctx.lineTo(3, -9.5);
      ctx.moveTo(-2, 12.5);
      ctx.lineTo(3, 9.5);
      ctx.stroke();

      ctx.strokeStyle = 'rgba(0, 0, 0, 0.45)';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.ellipse(-1, 0, 10.5, 14.5, 0, 0, Math.PI * 2);
      ctx.stroke();

      // Goalkeeper padded gloves
      if (isGk) {
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(8, -11, 3.6, 0, Math.PI * 2);
        ctx.arc(8, 11, 3.6, 0, Math.PI * 2);
        ctx.fill();
      }

      // Head & Hair
      ctx.fillStyle = p.skin;
      ctx.beginPath();
      ctx.arc(2.5, 0, 7.2, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = p.hair;
      ctx.beginPath();
      ctx.arc(0.4, 0, 6.8, Math.PI * 0.42, Math.PI * 1.58);
      ctx.fill();

      ctx.restore();

      // Upright jersey number badge & active overhead marker
      ctx.save();
      ctx.font = '900 10px "Segoe UI", system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = 'rgba(0, 0, 0, 0.72)';
      ctx.beginPath();
      ctx.arc(p.x - 10, p.y + 11, 7.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.fillText(String(p.num), p.x - 10, p.y + 11.4);

      if (p.id === this.activeBlueId && this.state === 'playing') {
        const bob = Math.sin(this.time * 8) * 2;
        ctx.fillStyle = '#ffd166';
        ctx.beginPath();
        ctx.moveTo(p.x, p.y - 21 + bob);
        ctx.lineTo(p.x - 6, p.y - 29 + bob);
        ctx.lineTo(p.x + 6, p.y - 29 + bob);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();
    }

    renderBallTrail(ctx) {
      const tr = this.ball.trail;
      if (tr.length < 2) return;
      ctx.save();
      for (let i = 0; i < tr.length; i++) {
        const pt = tr[i];
        const frac = (i + 1) / tr.length;
        ctx.fillStyle = `rgba(255, 236, 165, ${frac * 0.36})`;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, this.ball.radius * frac * 0.92, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    renderBall(ctx) {
      const b = this.ball;
      const liftY = b.z * 0.45;
      const scale = 1 + clamp(b.z / 120, 0, 0.42);
      const r = b.radius * scale;

      ctx.save();

      // Realistic ground shadow offset & softened by ball height
      const shadowScale = clamp(1 - b.z / 180, 0.48, 1);
      ctx.fillStyle = `rgba(0, 0, 0, ${0.42 * shadowScale})`;
      ctx.beginPath();
      ctx.ellipse(
        b.x + 3 + b.z * 0.16,
        b.y + 4 + b.z * 0.12,
        b.radius * 1.08 * shadowScale,
        b.radius * 0.78 * shadowScale,
        0, 0, Math.PI * 2
      );
      ctx.fill();

      // Ball sphere
      ctx.translate(b.x, b.y - liftY);
      const sphereGrad = ctx.createRadialGradient(-r * 0.32, -r * 0.32, r * 0.15, 0, 0, r);
      sphereGrad.addColorStop(0, '#ffffff');
      sphereGrad.addColorStop(0.72, '#e6edf5');
      sphereGrad.addColorStop(1, '#9fb0c2');
      ctx.fillStyle = sphereGrad;
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.fill();

      // Rotating classic pentagon panels clipped to ball
      ctx.save();
      ctx.beginPath();
      ctx.arc(0, 0, r - 0.5, 0, Math.PI * 2);
      ctx.clip();
      ctx.rotate(b.rot);
      ctx.fillStyle = '#1b2430';
      // Center pentagon
      this.drawPentagon(ctx, 0, 0, r * 0.38);
      // Outer partial pentagons
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * Math.PI * 2;
        this.drawPentagon(ctx, Math.cos(a) * r * 0.92, Math.sin(a) * r * 0.92, r * 0.34);
      }
      ctx.restore();

      // Crisp outer rim
      ctx.strokeStyle = 'rgba(15, 22, 34, 0.65)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.stroke();

      ctx.restore();
    }

    drawPentagon(ctx, cx, cy, r) {
      ctx.beginPath();
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * Math.PI * 2 - Math.PI / 2;
        const px = cx + Math.cos(a) * r;
        const py = cy + Math.sin(a) * r;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fill();
    }

    renderRings(ctx) {
      ctx.save();
      for (const rg of this.rings) {
        ctx.strokeStyle = rg.color;
        ctx.globalAlpha = Math.max(0, rg.alpha);
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(rg.x, rg.y, rg.r, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.restore();
    }

    renderParticles(ctx) {
      ctx.save();
      for (const pt of this.particles) {
        const alpha = clamp(pt.life / pt.maxLife, 0, 1);
        ctx.globalAlpha = alpha;
        ctx.fillStyle = pt.color;
        if (pt.kind === 'confetti') {
          ctx.save();
          ctx.translate(pt.x, pt.y);
          ctx.rotate(pt.rot);
          ctx.fillRect(-pt.size, -pt.size * 0.48, pt.size * 2, pt.size * 0.96);
          ctx.restore();
        } else {
          ctx.beginPath();
          ctx.arc(pt.x, pt.y, pt.size, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      ctx.restore();
    }

    renderFloodlightsAndAtmosphere(ctx) {
      ctx.save();

      // Subtle stadium floodlight diagonal beams from 4 corners
      const towers = [
        { x: 34, y: 34, tx: 390, ty: 290 },
        { x: CANVAS_W - 34, y: 34, tx: CANVAS_W - 390, ty: 290 },
        { x: 34, y: CANVAS_H - 34, tx: 390, ty: CANVAS_H - 290 },
        { x: CANVAS_W - 34, y: CANVAS_H - 34, tx: CANVAS_W - 390, ty: CANVAS_H - 290 },
      ];

      ctx.globalCompositeOperation = 'screen';
      towers.forEach((t) => {
        // Volumetric cone
        const cone = ctx.createRadialGradient(t.x, t.y, 10, t.tx, t.ty, 360);
        cone.addColorStop(0, 'rgba(255, 250, 224, 0.28)');
        cone.addColorStop(0.35, 'rgba(225, 240, 255, 0.08)');
        cone.addColorStop(1, 'rgba(225, 240, 255, 0)');
        ctx.fillStyle = cone;
        ctx.beginPath();
        ctx.arc(t.tx, t.ty, 360, 0, Math.PI * 2);
        ctx.fill();

        // Glowing lamp bank at tower corner
        const flare = ctx.createRadialGradient(t.x, t.y, 2, t.x, t.y, 44);
        flare.addColorStop(0, 'rgba(255, 255, 245, 0.95)');
        flare.addColorStop(0.35, 'rgba(255, 238, 180, 0.45)');
        flare.addColorStop(1, 'rgba(255, 238, 180, 0)');
        ctx.fillStyle = flare;
        ctx.beginPath();
        ctx.arc(t.x, t.y, 44, 0, Math.PI * 2);
        ctx.fill();
      });

      // Dramatic team-colored stadium flash during goal celebrations
      if (this.goalFlash > 0.02) {
        const pulse = 0.55 + 0.45 * Math.sin(this.time * 18);
        const a = this.goalFlash * 0.28 * pulse;
        ctx.fillStyle = this.goalFlashTeam === 'blue'
          ? `rgba(45, 145, 255, ${a})`
          : `rgba(255, 65, 85, ${a})`;
        ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
      }

      ctx.restore();
    }

    // =========================================================================
    // 12. STAGED SCREENSHOT PRESETS (?shot=menu|play|goal|end)
    // =========================================================================
    applyStagedShot(mode) {
      if (mode === 'menu') {
        this.enterMenu();
        // Lively showcase formation behind the menu card
        const showcase = {
          'blue-1':  [175, 414, 0],
          'blue-4':  [370, 270, 0.2],
          'blue-5':  [360, 560, -0.25],
          'blue-8':  [535, 340, 0.1],
          'blue-9':  [605, 430, -0.15],
          'red-1':   [1105, 414, Math.PI],
          'red-3':   [910, 275, Math.PI - 0.2],
          'red-6':   [920, 555, Math.PI + 0.25],
          'red-7':   [755, 495, Math.PI - 0.1],
          'red-10':  [678, 396, Math.PI + 0.1],
        };
        this.placePlayersFromMap(showcase);
        this.ball.x = PITCH.centerX;
        this.ball.y = PITCH.centerY;
        return;
      }

      if (mode === 'play') {
        this.state = 'playing';
        this.stagedFreeze = true;
        this.score = { blue: 2, red: 1 };
        this.matchTime = 78; // 01:18
        this.time = 14.2;

        const pos = {
          'blue-1':  [170, 414, 0],
          'blue-4':  [440, 260, 0.15],
          'blue-5':  [465, 565, -0.2],
          'blue-8':  [785, 290, 0.35],
          'blue-9':  [905, 422, -0.14], // Active striker driving into box
          'red-1':   [1112, 412, Math.PI + 0.08],
          'red-3':   [965, 310, Math.PI - 0.55],
          'red-6':   [975, 472, Math.PI + 0.45],
          'red-7':   [760, 455, Math.PI + 0.1],
          'red-10':  [620, 385, Math.PI - 0.1],
        };
        this.placePlayersFromMap(pos);

        const striker = this.players.find((p) => p.id === 'blue-9');
        this.activeBlueId = 'blue-9';
        striker.stamina = 0.72;
        this.ball.owner = striker;
        this.ball.x = striker.x + 25;
        this.ball.y = striker.y - 3;
        this.ball.z = 2;
        this.ball.trail = [
          { x: striker.x - 42, y: striker.y + 8 },
          { x: striker.x - 24, y: striker.y + 5 },
          { x: striker.x - 6,  y: striker.y + 1 },
          { x: striker.x + 12, y: striker.y - 1 },
        ];
        this.shotCharge = 0.74;
        this.spaceHeld = true;
        this.spaceWasOwner = true;

        this.spawnGrassBurst(striker.x - 14, striker.y + 5, 10);
        this.spawnGrassBurst(978, 476, 6);
        this.updateActivePlayerLabel();
        this.updateScoreboardDOM();
        this.syncOverlays();
        this.showToast('BLUE ON THE ATTACK!', 4);
        return;
      }

      if (mode === 'goal') {
        this.state = 'goal';
        this.stagedFreeze = true;
        this.score = { blue: 3, red: 1 };
        this.matchTime = 47; // 00:47
        this.time = 24.6;
        this.goalTimer = 2.1;
        this.goalFlash = 0.92;
        this.goalFlashTeam = 'blue';

        const pos = {
          'blue-1':  [195, 414, 0],
          'blue-4':  [560, 290, 0.25],
          'blue-5':  [585, 540, -0.25],
          'blue-8':  [910, 342, 0.45],
          'blue-9':  [995, 405, -0.22],
          'red-1':   [1122, 448, Math.PI - 0.8],
          'red-3':   [1025, 315, 0.4],
          'red-6':   [1045, 510, -0.5],
          'red-7':   [810, 468, 0.15],
          'red-10':  [680, 392, 0.1],
        };
        this.placePlayersFromMap(pos);

        // Ball buried deep in right net with visible net bulge & shot trail
        this.ball.owner = null;
        this.ball.x = PITCH.right + 32;
        this.ball.y = 382;
        this.ball.z = 5;
        this.ball.trail = [
          { x: 1005, y: 404 },
          { x: 1045, y: 398 },
          { x: 1085, y: 392 },
          { x: 1125, y: 387 },
          { x: 1162, y: 383 },
        ];
        this.nets.right.impactY = 382;
        this.nets.right.bulge = 72;

        // Populate goal celebration UI & fireworks
        this.ui.goalBanner.classList.add('team-blue');
        this.ui.goalBanner.classList.remove('team-red');
        this.ui.goalTeamLabel.textContent = 'STADIUM FC SCORES!';
        this.ui.goalScorer.textContent = '#9 A. VANCE';
        this.ui.goalTime.textContent = '00:47';
        this.ui.goalSpeed.textContent = '94 KM/H';
        this.ui.goalScoreBlue.textContent = '3';
        this.ui.goalScoreRed.textContent = '1';

        this.spawnGoalCelebrationParticles(PITCH.right + 22, 382, 'blue');
        // Advance particles slightly so they fan out photogenically
        for (let step = 0; step < 18; step++) {
          this.updateParticles(0.016);
        }

        this.updateScoreboardDOM();
        this.syncOverlays();
        return;
      }

      if (mode === 'end') {
        this.stagedFreeze = true;
        this.score = { blue: 3, red: 1 };
        this.matchTime = 0;
        this.time = 40.0;
        this.goalFlashTeam = 'blue';
        this.stats = {
          possession: { blue: 68, red: 52 },
          shots: { blue: 12, red: 7 },
          onTarget: { blue: 7, red: 4 },
          saves: { blue: 3, red: 4 },
          tackles: { blue: 9, red: 6 },
          goalsLog: [
            { team: 'blue', name: 'A. VANCE', num: 9, timeStr: '01:36', speedKmh: 86 },
            { team: 'red',  name: 'M. NOVA',  num: 10, timeStr: '01:12', speedKmh: 79 },
            { team: 'blue', name: 'J. CHEN',  num: 8, timeStr: '00:58', speedKmh: 82 },
            { team: 'blue', name: 'A. VANCE', num: 9, timeStr: '00:22', speedKmh: 94 },
          ],
        };

        this.state = 'fulltime';
        this.updateScoreboardDOM();
        this.populateFullTimeModal();
        this.syncOverlays();
      }
    }

    placePlayersFromMap(map) {
      for (const p of this.players) {
        const entry = map[p.id];
        if (entry) {
          p.x = entry[0];
          p.y = entry[1];
          p.facing = entry[2];
          p.vx = 0;
          p.vy = 0;
        }
      }
    }

    // =========================================================================
    // 13. MAIN ANIMATION LOOP
    // =========================================================================
    loop(ts) {
      const dt = Math.min(0.05, Math.max(0.001, (ts - this.lastFrameTs) / 1000));
      this.lastFrameTs = ts;

      this.update(dt);
      this.render();

      requestAnimationFrame((nextTs) => this.loop(nextTs));
    }
  }

  // Boot the game once DOM is ready
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => {
      window.__STADIUM_STRIKERS__ = new StadiumStrikersGame();
    });
  } else {
    window.__STADIUM_STRIKERS__ = new StadiumStrikersGame();
  }
})();
