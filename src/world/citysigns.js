import { FONTS, fitText, roundRect } from '../render/atlas.js';

// Everything written or painted in 花見台: blade signs, lit boxes, posters and the wall-high
// advertisements, drawn once into the city's own sign sheet. All the shops are made up.

const F = (k) => FONTS[k] || FONTS.gothic;

// a tall blade sign (tategaki): border tubes glowing round it
export function vSign(atlas, text, bg, fg, o = {}) {
  const chars = [...text];
  const w = o.w ?? 88, h = Math.round(w * (chars.length * (o.step ?? 0.98) + (o.head ? 1.25 : 0.35)));
  return atlas.draw(`cv:${text}:${bg}`, w, h, (c) => {
    c.fillStyle = bg;
    c.fillRect(0, 0, w, h);
    c.strokeStyle = o.edge ?? fg;
    c.lineWidth = w * 0.045;
    c.strokeRect(w * 0.06, w * 0.06, w * 0.88, h - w * 0.12);
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    let y = w * 0.18;
    if (o.head) {
      c.fillStyle = o.headBg ?? fg;
      c.beginPath();
      c.arc(w / 2, w * 0.6, w * 0.34, 0, Math.PI * 2);
      c.fill();
      c.fillStyle = o.headBg ? '#fff' : bg;
      c.font = `700 ${w * 0.4}px ${F('gothic')}`;
      c.fillText(o.head, w / 2, w * 0.62);
      y = w * 1.06;
    }
    const step = (h - y - w * 0.16) / chars.length;
    c.fillStyle = fg;
    c.font = `${o.font === 'bold' ? 400 : 700} ${Math.min(w * 0.7, step * 0.92)}px ${F(o.font ?? 'gothic')}`;
    chars.forEach((ch, i) => {
      const cy = y + step * (i + 0.5);
      if (ch === 'ー') {
        c.save();
        c.translate(w / 2, cy);
        c.rotate(Math.PI / 2);
        c.fillText(ch, 0, 0);
        c.restore();
      } else c.fillText(ch, w / 2, cy);
    });
  });
}

// a long lit box
export function hSign(atlas, text, sub, bg, fg, o = {}) {
  const w = o.w ?? 420, h = o.h ?? 84;
  return atlas.draw(`ch:${text}:${bg}:${w}`, w, h, (c) => {
    if (Array.isArray(bg)) {
      const g = c.createLinearGradient(0, 0, w, 0);
      bg.forEach((b, i) => g.addColorStop(i / (bg.length - 1), b));
      c.fillStyle = g;
    } else c.fillStyle = bg;
    c.fillRect(0, 0, w, h);
    if (o.stripe) {
      c.fillStyle = o.stripe;
      c.fillRect(0, h * 0.86, w, h * 0.14);
    }
    c.fillStyle = fg;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    const font = F(o.font ?? 'gothic');
    fitText(c, text, w * 0.9, h * (sub ? 0.5 : 0.66), font, o.font === 'bold' ? '400' : '700');
    c.fillText(text, w / 2, h * (sub ? 0.4 : 0.53));
    if (sub) {
      fitText(c, sub, w * 0.86, h * 0.2, F('gothic'), '500');
      c.fillText(sub, w / 2, h * 0.78);
    }
  });
}

const grad = (c, w, h, cols, vertical = true) => {
  const g = vertical ? c.createLinearGradient(0, 0, 0, h) : c.createLinearGradient(0, 0, w, 0);
  cols.forEach((k, i) => g.addColorStop(i / (cols.length - 1), k));
  c.fillStyle = g;
  c.fillRect(0, 0, w, h);
};
const petal = (c, x, y, r, a, col) => {
  c.save();
  c.translate(x, y);
  c.rotate(a);
  c.fillStyle = col;
  c.beginPath();
  c.ellipse(0, 0, r, r * 0.55, 0, 0, Math.PI * 2);
  c.fill();
  c.restore();
};
const blossom = (c, x, y, r, col, heart = '#e8608a') => {
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2 - Math.PI / 2;
    petal(c, x + Math.cos(a) * r * 0.55, y + Math.sin(a) * r * 0.55, r * 0.52, a, col);
  }
  c.fillStyle = heart;
  c.beginPath();
  c.arc(x, y, r * 0.16, 0, Math.PI * 2);
  c.fill();
};
const words = (c, text, x, y, size, font, fill, o = {}) => {
  c.textAlign = o.align ?? 'center';
  c.textBaseline = 'middle';
  fitText(c, text, o.max ?? 1e4, size, F(font), font === 'bold' ? '400' : '700');
  if (o.line) {
    c.lineJoin = 'round';
    c.strokeStyle = o.line;
    c.lineWidth = size * 0.16;
    c.strokeText(text, x, y);
  }
  c.fillStyle = fill;
  c.fillText(text, x, y);
};
// the sea at home in the evening: sun, Fuji, the railway crossing
function seaside(c, w, h) {
  grad(c, w, h, ['#3b4a9a', '#c86a9a', '#ff9e6a', '#ffd08a']);
  const y = h * 0.62;
  c.fillStyle = '#fff2c0';
  c.beginPath();
  c.arc(w * 0.68, y, h * 0.13, Math.PI, 0);
  c.fill();
  c.fillStyle = '#5a4a8a';
  c.beginPath();
  c.moveTo(w * 0.08, y);
  c.quadraticCurveTo(w * 0.22, h * 0.52, w * 0.27, h * 0.36);
  c.lineTo(w * 0.33, h * 0.36);
  c.quadraticCurveTo(w * 0.38, h * 0.52, w * 0.52, y);
  c.fill();
  c.fillStyle = '#ffe8ea';
  c.beginPath();
  c.moveTo(w * 0.255, h * 0.42);
  c.lineTo(w * 0.27, h * 0.36);
  c.lineTo(w * 0.33, h * 0.36);
  c.lineTo(w * 0.345, h * 0.42);
  c.lineTo(w * 0.32, h * 0.405);
  c.lineTo(w * 0.3, h * 0.43);
  c.lineTo(w * 0.28, h * 0.405);
  c.fill();
  c.fillStyle = '#4a4f9a';
  c.fillRect(0, y, w, h - y);
  for (let i = 0; i < 22; i++) {
    c.fillStyle = `rgba(255,224,160,${0.75 - i * 0.03})`;
    const ww = w * (0.05 + 0.012 * i) * (0.6 + 0.4 * Math.sin(i * 2.3));
    c.fillRect(w * 0.68 - ww / 2 + Math.sin(i * 1.7) * w * 0.02, y + 3 + i * h * 0.016, ww, h * 0.006);
  }
}
function soda(c, x, y, s) {
  // a can of cherry soda with drops round it
  c.save();
  c.translate(x, y);
  c.rotate(0.16);
  const g = c.createLinearGradient(-s * 0.3, 0, s * 0.3, 0);
  g.addColorStop(0, '#e85a8a');
  g.addColorStop(0.3, '#ffb4cc');
  g.addColorStop(1, '#d8386e');
  c.fillStyle = g;
  roundRect(c, -s * 0.3, -s * 0.55, s * 0.6, s * 1.1, s * 0.09);
  c.fill();
  c.fillStyle = '#d9dde2';
  c.beginPath();
  c.ellipse(0, -s * 0.54, s * 0.27, s * 0.07, 0, 0, Math.PI * 2);
  c.fill();
  blossom(c, 0, -s * 0.08, s * 0.26, '#fff');
  words(c, 'さくらソーダ', 0, s * 0.32, s * 0.12, 'maru', '#fff', { max: s * 0.52 });
  c.restore();
  for (let i = 0; i < 16; i++) {
    c.fillStyle = 'rgba(255,255,255,0.75)';
    c.beginPath();
    c.arc(x + Math.cos(i * 2.4) * s * (0.5 + (i % 4) * 0.13), y + Math.sin(i * 1.9) * s * (0.4 + (i % 3) * 0.12), s * (0.015 + (i % 3) * 0.013), 0, Math.PI * 2);
    c.fill();
  }
}
// a girl with headphones against the night, seen from behind the shoulder (a record sleeve)
function listener(c, x, y, s, hair = '#e07a3a') {
  c.fillStyle = '#f6d8c8';
  c.beginPath();
  c.ellipse(x, y, s * 0.23, s * 0.27, 0, 0, Math.PI * 2);
  c.fill();
  c.fillStyle = hair;
  c.beginPath();
  c.moveTo(x - s * 0.27, y + s * 0.12);
  c.quadraticCurveTo(x - s * 0.36, y - s * 0.38, x, y - s * 0.38);
  c.quadraticCurveTo(x + s * 0.36, y - s * 0.38, x + s * 0.27, y + s * 0.12);
  c.lineTo(x + s * 0.2, y - s * 0.02);
  c.quadraticCurveTo(x + s * 0.12, y - s * 0.16, x + s * 0.08, y - s * 0.01);
  c.quadraticCurveTo(x, y - s * 0.17, x - s * 0.07, y);
  c.quadraticCurveTo(x - s * 0.14, y - s * 0.16, x - s * 0.2, y - s * 0.02);
  c.fill();
  for (const e of [-1, 1]) {
    c.beginPath();
    c.moveTo(x + e * s * 0.24, y - s * 0.2);
    c.quadraticCurveTo(x + e * s * 0.62, y - s * 0.1, x + e * s * 0.46, y + s * 0.62);
    c.quadraticCurveTo(x + e * s * 0.4, y + s * 0.2, x + e * s * 0.24, y);
    c.fill();
  }
  c.strokeStyle = '#273049';
  c.lineWidth = s * 0.028;
  c.lineCap = 'round';
  for (const e of [-1, 1]) {
    c.beginPath();
    c.arc(x + e * s * 0.1, y + s * 0.07, s * 0.045, Math.PI * 1.1, Math.PI * 1.9, true);
    c.stroke();
  }
  c.beginPath();
  c.arc(x, y + s * 0.13, s * 0.04, 0.3, Math.PI - 0.3);
  c.stroke();
  c.strokeStyle = '#f4f6fa';
  c.lineWidth = s * 0.06;
  c.beginPath();
  c.arc(x, y - s * 0.04, s * 0.33, Math.PI * 1.06, Math.PI * 1.94);
  c.stroke();
  c.fillStyle = '#ff6a9a';
  for (const e of [-1, 1]) {
    roundRect(c, x + e * s * 0.31 - s * 0.06, y - s * 0.09, s * 0.12, s * 0.22, s * 0.05);
    c.fill();
  }
}

// painted advertisements: draw(c, w, h)
export const ADS = {
  sea: (c, w, h) => {
    seaside(c, w, h);
    words(c, '海まで、ひと駅。', w * 0.5, h * 0.17, h * 0.15, 'mincho', '#fff', { max: w * 0.9 });
    words(c, '汐風線で 桜ヶ浜へ', w * 0.5, h * 0.9, h * 0.08, 'gothic', '#fff', { max: w * 0.8 });
  },
  soda: (c, w, h) => {
    grad(c, w, h, ['#ffe6f0', '#ff9cc0'], false);
    for (let i = 0; i < 9; i++) blossom(c, ((i * 0.37) % 1) * w, ((i * 0.61 + 0.1) % 1) * h, h * (0.05 + (i % 3) * 0.03), 'rgba(255,255,255,0.8)', '#ffd24a');
    soda(c, w * 0.24, h * 0.52, h * 0.72);
    words(c, '春、はじける。', w * 0.66, h * 0.4, h * 0.2, 'bold', '#d8386e', { max: w * 0.56, line: '#fff' });
    words(c, 'さくらソーダ 新発売', w * 0.66, h * 0.68, h * 0.1, 'maru', '#8a2a4a', { max: w * 0.54 });
  },
  song: (c, w, h) => {
    grad(c, w, h, ['#1a1f4a', '#5a3a8a', '#e8709a']);
    for (let i = 0; i < 60; i++) {
      c.fillStyle = `rgba(255,255,255,${0.25 + (i % 4) * 0.15})`;
      c.fillRect((i * 97.3) % w, (i * 41.7) % (h * 0.6), 1.6, 1.6);
    }
    for (let i = 0; i < 34; i++) {
      const hh = h * (0.05 + 0.13 * Math.abs(Math.sin(i * 0.9) * Math.cos(i * 0.31)));
      c.fillStyle = i % 2 ? '#7ae0ff' : '#ff9ac8';
      c.fillRect(w * 0.03 + (i * w * 0.94) / 34, h * 0.97 - hh, (w * 0.94) / 48, hh);
    }
    listener(c, w * 0.25, h * 0.5, h * 0.62);
    words(c, '夜明けのホーム', w * 0.68, h * 0.38, h * 0.16, 'maru', '#fff', { max: w * 0.54 });
    words(c, 'NEW SINGLE  ON AIR', w * 0.68, h * 0.6, h * 0.075, 'latin', '#ffd0e4', { max: w * 0.5 });
  },
  fair: (c, w, h) => {
    grad(c, w, h, ['#fff6da', '#ffd98a']);
    for (let i = 0; i < 14; i++) blossom(c, (i % 2 ? 0.06 : 0.94) * w + Math.sin(i * 3) * w * 0.05, (i / 14) * h, h * 0.09, '#ff9cba');
    words(c, '花見台 春まつり', w * 0.5, h * 0.36, h * 0.24, 'brush', '#c0392b', { max: w * 0.76, line: '#fff' });
    words(c, '駅前広場・センター街  4月いっぱい', w * 0.5, h * 0.72, h * 0.1, 'gothic', '#7a4a1f', { max: w * 0.74 });
  },
  phone: (c, w, h) => {
    grad(c, w, h, ['#0f2a4a', '#1f8ac0']);
    c.fillStyle = '#0a1018';
    roundRect(c, w * 0.1, h * 0.12, h * 0.4, h * 0.76, h * 0.05);
    c.fill();
    c.save();
    c.beginPath();
    c.rect(w * 0.1 + h * 0.025, h * 0.16, h * 0.35, h * 0.68);
    c.clip();
    c.translate(w * 0.1 + h * 0.025, h * 0.16);
    seaside(c, h * 0.5, h * 0.68);
    c.restore();
    words(c, 'きれいに、のこそう。', w * 0.66, h * 0.42, h * 0.15, 'gothic', '#fff', { max: w * 0.54 });
    words(c, 'MIRAI PHONE', w * 0.66, h * 0.66, h * 0.1, 'latin', '#9ae0ff', { max: w * 0.5 });
  },
  ramen: (c, w, h) => {
    grad(c, w, h, ['#c0281f', '#7a1410']);
    const x = w * 0.27, y = h * 0.6, r = h * 0.34;
    c.fillStyle = '#f6efe0';
    c.beginPath();
    c.ellipse(x, y, r, r * 0.42, 0, 0, Math.PI * 2);
    c.fill();
    c.beginPath();
    c.moveTo(x - r, y);
    c.quadraticCurveTo(x, y + r * 1.35, x + r, y);
    c.fill();
    c.fillStyle = '#d88a3a';
    c.beginPath();
    c.ellipse(x, y, r * 0.88, r * 0.34, 0, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = '#fff0c0';
    c.beginPath();
    c.ellipse(x - r * 0.3, y - r * 0.04, r * 0.2, r * 0.13, 0, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = '#ffa02a';
    c.beginPath();
    c.ellipse(x - r * 0.3, y - r * 0.04, r * 0.1, r * 0.07, 0, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = '#7a4a2a';
    c.beginPath();
    c.ellipse(x + r * 0.28, y, r * 0.3, r * 0.15, 0.2, 0, Math.PI * 2);
    c.fill();
    c.strokeStyle = 'rgba(255,255,255,0.5)';
    c.lineWidth = h * 0.02;
    for (const d of [-0.4, 0, 0.4]) {
      c.beginPath();
      c.moveTo(x + d * r, y - r * 0.5);
      c.bezierCurveTo(x + d * r + r * 0.2, y - r * 0.8, x + d * r - r * 0.2, y - r * 1.0, x + d * r, y - r * 1.35);
      c.stroke();
    }
    words(c, '龍月', w * 0.7, h * 0.4, h * 0.4, 'brush', '#ffe9b0', { max: w * 0.46 });
    words(c, 'らーめん・夜二時まで', w * 0.7, h * 0.78, h * 0.1, 'gothic', '#fff', { max: w * 0.48 });
  },
  game: (c, w, h) => {
    grad(c, w, h, ['#22104a', '#6a1f8a'], false);
    for (let i = 0; i < 12; i++) {
      c.fillStyle = ['#ff4a8a', '#4ae0ff', '#ffe14a'][i % 3];
      const s = h * 0.05;
      c.fillRect(((i * 0.29) % 1) * w, ((i * 0.47) % 1) * h, s, s);
    }
    words(c, 'ピコピコ', w * 0.5, h * 0.4, h * 0.36, 'bold', '#ffe14a', { max: w * 0.84, line: '#ff3a7a' });
    words(c, 'GAME PARK  1F クレーン・プリクラ', w * 0.5, h * 0.78, h * 0.12, 'gothic', '#fff', { max: w * 0.84 });
  },
};

export function adPanel(atlas, id, w, h) {
  return atlas.draw(`cad:${id}:${w}x${h}`, w, h, (c) => ADS[id](c, w, h));
}
