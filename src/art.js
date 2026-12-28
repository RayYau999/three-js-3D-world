import * as THREE from 'three';
import { canvasTexture, random } from './geometry.js';

const rng = random(7311);
const choose = (a) => a[Math.floor(rng() * a.length)];
const diffuse = (map) => new THREE.MeshLambertMaterial({ map, vertexColors: true });
function grain(ctx, w, h, count, alpha = 0.1) {
  for (let i = 0; i < count; i++) {
    ctx.fillStyle = rng() > 0.5 ? `rgba(255,244,218,${rng() * alpha})` : `rgba(6,9,16,${rng() * alpha})`;
    ctx.fillRect(rng() * w, rng() * h, 1 + rng() * 2, 1 + rng() * 1.5);
  }
}

function makeFacade(style) {
  const brick = style === 'brick' || style === 'umber';
  const tower = style === 'glass';
  const base = { brick: '#71534e', umber: '#806558', stone: '#8a8684', slate: '#616c78', glass: '#434f60' }[
    style
  ];
  const lit = ['#e5b782', '#d5a071', '#daca9f', '#e3cda9', '#bfc9be', '#dfc09c'];
  const W = 512,
    H = 640,
    floors = 5,
    bays = 4;
  const emission = document.createElement('canvas');
  emission.width = W;
  emission.height = H;
  const ec = emission.getContext('2d');
  ec.fillStyle = '#000';
  ec.fillRect(0, 0, W, H);
  const map = canvasTexture(
    W,
    H,
    (ctx) => {
      ctx.fillStyle = base;
      ctx.fillRect(0, 0, W, H);
      if (brick) {
        for (let row = 0; row < H / 6; row++)
          for (let x = -(row % 2) * 9; x < W; x += 18) {
            ctx.fillStyle =
              rng() > 0.45 ? `rgba(37,27,30,${rng() * 0.23})` : `rgba(230,194,163,${rng() * 0.13})`;
            ctx.fillRect(x + 1, row * 6 + 1, 17, 5);
          }
      } else {
        for (let y = 0; y < H; y += 16) {
          ctx.fillStyle = '#25263726';
          ctx.fillRect(0, y, W, 1.3);
        }
      }
      for (let row = 0; row < floors; row++)
        for (let col = 0; col < bays; col++) {
          const ox = col * 128,
            oy = row * 128;
          const x = ox + (tower ? 6 : 23),
            y = oy + (tower ? 7 : 22),
            w = tower ? 115 : 82,
            h = tower ? 110 : 81;
          ctx.fillStyle = '#27252d66';
          ctx.fillRect(x - 5, y - 6, w + 12, h + 15);
          ctx.fillStyle = brick ? '#987c69' : '#92908f';
          ctx.fillRect(x - 4, y - 5, w + 8, h + 9);
          ctx.fillStyle = '#242934';
          ctx.fillRect(x - 1, y - 2, w + 2, h + 4);
          const on = rng() < (tower ? 0.32 : 0.47);
          const color = on ? choose(lit) : choose(['#425263', '#364451', '#4c5363', '#374555']);
          const gradient = ctx.createLinearGradient(0, y, 0, y + h);
          gradient.addColorStop(0, on ? '#927861' : '#5d677c');
          gradient.addColorStop(0.24, color);
          gradient.addColorStop(1, on ? color : '#273642');
          ctx.fillStyle = gradient;
          ctx.fillRect(x + 2, y + 2, w - 4, h - 4);
          if (on) {
            ec.fillStyle = color;
            ec.fillRect(x + 2, y + 2, w - 4, h - 4);
          }
          const shade = Math.floor(rng() * 5) * 6;
          ctx.fillStyle = on ? '#867461' : '#48515b';
          ctx.fillRect(x + 2, y + 2, w - 4, shade);
          ec.fillStyle = '#16171b';
          ec.fillRect(x + 2, y + 2, w - 4, shade);
          for (let j = 2; j < shade; j += 4) {
            ctx.fillStyle = '#232b393b';
            ctx.fillRect(x + 2, y + j, w - 4, 1);
          }
          if (rng() < 0.45) {
            const cw = 9 + rng() * 18;
            ctx.fillStyle = on ? '#ae936f' : '#353f4b';
            ctx.fillRect(x + 3, y + shade, cw, h - shade - 2);
            ec.fillStyle = '#28221d';
            ec.fillRect(x + 3, y + shade, cw, h - shade - 2);
          }
          for (const dc of [ctx, ec]) {
            dc.fillStyle = dc === ctx ? '#323b43' : '#090b0f';
            dc.fillRect(x + w / 2 - 2, y, 4, h);
            dc.fillRect(x, y + (tower ? h * 0.72 : h * 0.34), w, 3);
          }
          ctx.fillStyle = brick ? '#aa917b' : '#a0a09b';
          ctx.fillRect(x - 6, y + h + 1, w + 12, 3);
          ctx.fillStyle = '#34343c66';
          ctx.fillRect(x - 6, y + h + 4, w + 12, 3);
          if (!brick && !tower) {
            ctx.fillStyle = '#31333b48';
            ctx.fillRect(ox + 2, oy, 2, 128);
            ctx.fillRect(ox, oy + 125, 128, 3);
          }
        }
      grain(ctx, W, H, 15000, 0.055);
    },
    true,
  );
  const em = new THREE.CanvasTexture(emission);
  em.colorSpace = THREE.SRGBColorSpace;
  em.wrapS = em.wrapT = THREE.RepeatWrapping;
  em.anisotropy = 4;
  const material = new THREE.MeshLambertMaterial({
    map,
    emissiveMap: em,
    emissive: 0xffe6d1,
    emissiveIntensity: 0.75,
    vertexColors: true,
  });
  // Bounds of the glass inside each 128 px facade tile, using bottom-up UVs.
  material.userData.windowCell = tower ? [8 / 128, 13 / 128, 119 / 128, 119 / 128] :
    [25 / 128, 27 / 128, 103 / 128, 104 / 128];
  return material;
}

export const stores = [
  ['ROXY', 'PICTURE HOUSE', '#172f38', '#ffd496'],
  ['Night Owl', 'DINER  •  OPEN 24 HRS', '#246466', '#f4e3bd'],
  ['LUCKY 8', 'BILLIARDS CLUB', '#78504a', '#ffde95'],
  ['LUMEN', 'RECORDS & TAPES', '#363647', '#ffbd97'],
  ['BAY LIQUOR', 'WINES  /  SPIRITS', '#5f302e', '#ffcc92'],
  ['ARCADIA', 'VIDEO ARCADE', '#235660', '#89f6dc'],
  ['GOLD STAR', 'PAWN & EXCHANGE', '#4d3d37', '#ffd17a'],
  ['MERCURY', 'AUTO ELECTRIC', '#2b4959', '#c9e6d9'],
  ['MOTEL PALMS', 'VACANCY', '#473b50', '#fbc3b2'],
  ['SUN WAH', 'NOODLE HOUSE', '#79352f', '#ffe1a3'],
  ['Port Supply', 'HARDWARE & MARINE', '#315755', '#dce9cf'],
  ['ORCHID', 'COCKTAIL LOUNGE', '#503e53', '#ffc8d4'],
  ['MARLOW', 'DELICATESSEN', '#3f5143', '#ead8a5'],
  ['HI-FI', 'STEREO & REPAIR', '#3c4355', '#d0e7e8'],
  ['UNION CAB', 'DISPATCH OFFICE', '#775730', '#ffdc90'],
  ['CENTRAL', 'NEWS & TOBACCO', '#354558', '#d5dac9'],
];

class Signs {
  constructor() {
    this.items = new Map();
    this.count = 0;
    this.texture = canvasTexture(4096, 2048, (c) => {
      this.ctx = c;
      c.fillStyle = '#242a32';
      c.fillRect(0, 0, 4096, 2048);
    });
    this.material = new THREE.MeshBasicMaterial({ map: this.texture, vertexColors: true, toneMapped: false });
  }
  add(key, w, h, draw) {
    const n = this.count++,
      col = n % 8,
      row = Math.floor(n / 8),
      x = col * 512,
      y = row * 256;
    const c = this.ctx;
    c.save();
    c.beginPath();
    c.rect(x, y, 512, 256);
    c.clip();
    c.translate(x, y);
    c.scale(512 / w, 256 / h);
    draw(c, w, h);
    c.restore();
    this.items.set(key, [(x + 1) / 4096, 1 - (y + 255) / 2048, (x + 511) / 4096, 1 - (y + 1) / 2048]);
    this.texture.needsUpdate = true;
  }
}

function makeSigns() {
  const signs = new Signs();
  stores.forEach(([name, tag, bg, fg], i) =>
    signs.add(`shop${i}`, 600, 110, (c, w, h) => {
      c.fillStyle = bg;
      c.fillRect(0, 0, w, h);
      c.strokeStyle = fg;
      c.lineWidth = 1.8;
      c.strokeRect(7, 6, w - 14, h - 12);
      c.textAlign = 'center';
      c.fillStyle = fg;
      c.font = `${i === 1 || i === 10 ? 'italic bold 60px Georgia' : '800 56px "Barlow Condensed", Arial'}`;
      c.fillText(name, w / 2, 65, w - 42);
      c.font = '600 15px "Barlow", Arial';
      c.letterSpacing = '4px';
      c.fillText(tag, w / 2, 90, w - 56);
    }),
  );
  const vertical = (key, word, bg, ink) =>
    signs.add(key, 106, 480, (c, w, h) => {
      c.fillStyle = bg;
      c.fillRect(0, 0, w, h);
      c.strokeStyle = ink;
      c.lineWidth = 3;
      c.shadowBlur = 6;
      c.shadowColor = ink;
      c.strokeRect(6, 6, w - 12, h - 12);
      c.strokeRect(11, 11, w - 22, h - 22);
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.fillStyle = ink;
      c.font = '700 75px "Barlow Condensed",Arial';
      [...word].forEach((ch, i) => c.fillText(ch, w / 2, ((i + 0.5) * (h - 38)) / word.length + 20));
    });
  vertical('hotel', 'HOTEL', '#193e48', '#83efda');
  vertical('diner', 'DINER', '#68424b', '#ffd2a8');
  vertical('roxy', 'ROXY', '#743d40', '#ffca87');
  signs.add('marquee', 600, 158, (c, w, h) => {
    c.fillStyle = '#e3c69d';
    c.fillRect(0, 0, w, h);
    c.fillStyle = '#847868';
    for (let j = 7; j < h; j += 36) c.fillRect(0, j, w, 1.5);
    c.textAlign = 'center';
    c.fillStyle = '#3d3031';
    c.font = '700 52px "Barlow Condensed",Arial';
    c.fillText('MIDNIGHT RUN', 300, 77);
    c.font = '600 25px "Barlow",Arial';
    c.fillText('LATE SHOW   •   10:30 PM', 300, 124);
  });
  signs.add('billboard', 600, 260, (c, w, h) => {
    c.fillStyle = '#d5bc8f';
    c.fillRect(0, 0, w, h);
    c.fillStyle = '#193c42';
    c.fillRect(9, 9, w - 18, h - 18);
    c.fillStyle = '#e4aa71';
    c.beginPath();
    c.arc(475, 92, 55, 0, Math.PI * 2);
    c.fill();
    for (let i = 0; i < 5; i++) {
      c.fillStyle = i % 2 ? '#193c42' : '#68958e';
      c.beginPath();
      c.moveTo(320, 170 + i * 9);
      c.lineTo(503, 104 + i * 12);
      c.lineTo(637, 173 + i * 9);
      c.fill();
    }
    c.fillStyle = '#f0daae';
    c.font = 'italic 53px Georgia';
    c.fillText('Escape to', 30, 79);
    c.font = '800 79px "Barlow Condensed",Arial';
    c.fillText('PORT SABLE', 28, 159, 365);
    c.font = '600 16px "Barlow",Arial';
    c.letterSpacing = '3px';
    c.fillText('THE CITY BY THE SEA', 32, 211);
  });
  signs.add('plate', 280, 94, (c, w, h) => {
    c.fillStyle = '#c9a56d';
    c.fillRect(0, 0, w, h);
    c.fillStyle = '#202e3d';
    c.fillRect(4, 4, w - 8, h - 8);
    c.fillStyle = '#e5c28c';
    c.textAlign = 'center';
    c.font = 'bold 14px Arial';
    c.fillText('P O R T   S A B L E', 140, 23);
    c.font = '700 58px "Barlow Condensed",Arial';
    c.fillText('N I G H T 8', 140, 76);
  });
  signs.add('tail-lens', 300, 92, (c, w, h) => {
    c.fillStyle = '#54272f';
    c.fillRect(0, 0, w, h);
    for (let i = 0; i < 4; i++) {
      const x = 3 + i * 74,
        amber = i === 3,
        g = c.createLinearGradient(0, 0, 0, h);
      g.addColorStop(0, amber ? '#b87944' : '#a53840');
      g.addColorStop(0.24, amber ? '#ffcd86' : '#ff7160');
      g.addColorStop(0.47, amber ? '#ffb872' : '#f44944');
      g.addColorStop(1, amber ? '#a46441' : '#8c343e');
      c.fillStyle = g;
      c.fillRect(x, 3, 69, 85);
      for (let j = 0; j < 21; j++) {
        c.fillStyle = j % 3 ? '#48283140' : '#ffe5c93d';
        c.fillRect(x + 2 + j * 3, 5, 1.3, 80);
      }
      if (i === 0) {
        c.fillStyle = '#d5beb1';
        c.fillRect(x, 60, 69, 24);
      }
      c.fillStyle = '#68323b';
      c.fillRect(x, 55, 69, 4);
      c.fillStyle = '#ffcbab57';
      c.fillRect(x + 2, 12, 65, 3);
      c.fillRect(x + 2, 47, 65, 1.7);
    }
  });
  signs.add('vesper', 320, 54, (c, w, h) => {
    c.fillStyle = '#3c3640';
    c.fillRect(0, 0, w, h);
    c.fillStyle = '#d7cfbf';
    c.textAlign = 'center';
    c.font = 'italic 700 38px "Barlow Condensed",Arial';
    c.fillText('V E S P E R    G T', 160, 40);
  });
  signs.add('works', 640, 200, (c, w, h) => {
    c.fillStyle = '#526168';
    c.fillRect(0, 0, w, h);
    for (let y = 0; y < h; y += 9) {
      c.fillStyle = '#2538415c';
      c.fillRect(0, y, w, 2);
      c.fillStyle = '#a5a9a136';
      c.fillRect(0, y + 3, w, 2);
    }
    c.strokeStyle = '#e2c9a9';
    c.lineWidth = 2;
    c.strokeRect(113, 44, 414, 109);
    c.fillStyle = '#e4cfac';
    c.textAlign = 'center';
    c.font = 'italic 800 59px "Barlow Condensed",Arial';
    c.fillText('MERCURY', 320, 112);
    c.font = '600 13px Barlow,Arial';
    c.letterSpacing = '4px';
    c.fillText('24 HOUR MOTOR WORKS', 320, 137);
  });
  signs.add('clockface', 220, 220, (c, w, h) => {
    c.fillStyle = '#565865';
    c.fillRect(0, 0, w, h);
    c.fillStyle = '#ccbb9d';
    c.beginPath();
    c.arc(110, 110, 95, 0, Math.PI * 2);
    c.fill();
    c.strokeStyle = '#5e5657';
    c.lineWidth = 5;
    c.beginPath();
    c.arc(110, 110, 86, 0, Math.PI * 2);
    c.stroke();
    c.translate(110, 110);
    for (let i = 0; i < 12; i++) {
      c.rotate(Math.PI / 6);
      c.fillStyle = '#695b59';
      c.fillRect(-2, -78, 4, 10);
    }
    c.lineCap = 'round';
    c.lineWidth = 6;
    c.beginPath();
    c.moveTo(-44, 13);
    c.lineTo(0, 0);
    c.lineTo(-53, -32);
    c.stroke();
  });
  signs.add('taxi', 240, 76, (c, w, h) => {
    c.fillStyle = '#ffd992';
    c.fillRect(0, 0, w, h);
    c.fillStyle = '#332c29';
    c.textAlign = 'center';
    c.font = 'bold 60px Arial';
    c.fillText('TAXI', 120, 61);
  });
  signs.add('police', 320, 100, (c, w, h) => {
    c.fillStyle = '#d5d9d4';
    c.fillRect(0, 0, w, h);
    c.fillStyle = '#293c4c';
    c.textAlign = 'center';
    c.font = 'italic 800 72px "Barlow Condensed",Arial';
    c.fillText('POLICE', 160, 72);
  });
  signs.add('street', 440, 90, (c, w, h) => {
    c.fillStyle = '#315656';
    c.fillRect(0, 0, w, h);
    c.strokeStyle = '#c6d5bd';
    c.lineWidth = 3;
    c.strokeRect(5, 5, w - 10, h - 10);
    c.fillStyle = '#e3e5ce';
    c.textAlign = 'center';
    c.font = '600 48px "Barlow Condensed",Arial';
    c.fillText('MARLOW  AV', 220, 62);
  });
  for (let i = 0; i < 3; i++)
    signs.add(`poster${i}`, 220, 320, (c, w, h) => {
      const bg = ['#e3bf91', '#87a9a0', '#cd978b'][i],
        ink = ['#803c3a', '#24454c', '#493b52'][i];
      c.fillStyle = bg;
      c.fillRect(0, 0, w, h);
      c.fillStyle = ink;
      c.fillRect(8, 8, 204, 304);
      c.fillStyle = bg;
      c.beginPath();
      c.arc(145, 112, 58, 0, Math.PI * 2);
      c.fill();
      for (let j = 0; j < 7; j++) {
        const xx = 12 + j * 32,
          yy = 159 + Math.sin(j * 23) * 22;
        c.fillStyle = ink;
        c.fillRect(xx, yy, 25, 109);
        for (let n = 0; n < 3; n++) {
          c.fillStyle = bg;
          c.fillRect(xx + 4 + n * 6, yy + 7, 2, 6);
        }
      }
      c.fillStyle = bg;
      c.fillRect(17, 250, 184, 1.3);
      c.font = '700 36px "Barlow Condensed",Arial';
      c.textAlign = 'center';
      c.fillText(['NIGHT RUN', 'TIDELINE', 'LOW SIGNAL'][i], 110, 240, 182);
      c.font = '600 9px Barlow,Arial';
      c.letterSpacing = '2px';
      c.fillText(['THE ROXY PRESENTS', 'PORT SABLE RECORDS', 'LIVE AT THE ORCHID'][i], 110, 33, 175);
      c.fillText('PORT SABLE • AFTER HOURS', 110, 276, 175);
      c.fillRect(77, 290, 66, 2);
    });
  return signs;
}

function shopWindow(kind) {
  const palettes = [
    ['#403c3d', '#bc9a73', '#826b58'],
    ['#374a4b', '#b0aa87', '#627776'],
    ['#3d404a', '#a49a8c', '#676675'],
    ['#494648', '#ad8c73', '#80665e'],
  ];
  const [ceiling, wall, shade] = palettes[kind];
  return new THREE.MeshBasicMaterial({
    vertexColors: true,
    toneMapped: false,
    map: canvasTexture(
      1024,
      320,
      (c, w, h) => {
        const g = c.createLinearGradient(0, 0, 0, h);
        g.addColorStop(0, ceiling);
        g.addColorStop(0.26, shade);
        g.addColorStop(0.27, wall);
        g.addColorStop(0.68, wall);
        g.addColorStop(0.69, shade);
        g.addColorStop(1, ceiling);
        c.fillStyle = g;
        c.fillRect(0, 0, w, h);
        for (let n = 0; n < 9; n++) {
          c.strokeStyle = '#161d2833';
          c.lineWidth = 1.5;
          c.beginPath();
          c.moveTo(n * 175 - 190, 0);
          c.lineTo(n * 109 + 76, 86);
          c.stroke();
        }
        const box = (x, y, bw, bh, color) => {
          c.fillStyle = color;
          c.fillRect(x, y, bw, bh);
        };
        const ellipse = (x, y, rx, ry, col) => {
          c.fillStyle = col;
          c.beginPath();
          c.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
          c.fill();
        };
        const inks = ['#80645b', '#73827b', '#b39b74', '#857d83', '#ac8c7c', '#655f64'];
        if (kind === 1) {
          box(0, 151, w, 7, '#647370');
          box(0, 159, w, 2, '#d7c8aa');
          for (let i = 0; i < 6; i++) {
            const x = 35 + i * 178;
            box(x, 99, 49, 44, '#4e585a');
            box(x + 3, 102, 43, 38, '#c7af8f');
            ellipse(x + 25, 118, 12, 11, '#aa7967');
            box(x + 11, 133, 29, 2, '#77746b');
            box(x + 62, 45, 2, 56, '#444a4a');
            ellipse(x + 63, 103, 22, 10, '#4d6e6c');
            ellipse(x + 63, 108, 19, 3, '#f1d4a2');
            box(x + 25, 205, 98, 25, '#8e6255');
            box(x + 27, 203, 94, 5, '#b78368');
            box(x + 70, 229, 6, 36, '#657073');
            ellipse(x + 74, 199, 39, 5, '#dfc6a1');
            box(x + 71, 199, 6, 47, '#777f7b');
          }
          box(0, 250, w, 7, '#799696');
          box(0, 258, w, 14, '#5d7878');
          for (let i = 0; i < 7; i++) {
            const x = 62 + i * 151;
            box(x - 3, 268, 6, 41, '#a4a7a0');
            ellipse(x, 301, 17, 3, '#586461');
            ellipse(x, 266, 25, 8, '#945e53');
            ellipse(x, 263, 23, 5, '#be8670');
          }
        } else if (kind === 2) {
          for (let j = 0; j < 2; j++)
            for (let n = 0; n < 15; n++) {
              const x = n * 68 + 12,
                y = 95 + j * 60;
              box(x - 2, y - 2, 44, 47, '#4d4a4b');
              box(x, y, 41, 43, choose(inks));
              c.fillStyle = choose(inks);
              c.beginPath();
              c.arc(x + 22, y + 21, 13, 0, Math.PI * 2);
              c.fill();
              box(x + 4, y + 36, 24, 2, '#d4c6ac');
            }
          for (let n = 0; n < 5; n++) {
            const x = 34 + n * 210;
            box(x, 231, 141, 52, '#62594e');
            for (let k = 0; k < 23; k++) {
              const y = 222 + rng() * 8;
              box(x + k * 5.7, y, 5, 21, choose(inks));
            }
            box(x - 3, 244, 148, 5, '#997f66');
          }
        } else {
          for (let bay = 0; bay < 5; bay++) {
            const xx = 20 + bay * 200;
            box(xx, 99, 167, 108, '#6d6459');
            for (let row = 0; row < 3; row++) {
              const by = 128 + row * 36;
              for (let i = 0; i < 15; i++) {
                const ph = 9 + rng() * 18,
                  pw = 6 + rng() * 5;
                box(xx + 8 + i * 10, by - ph, pw, ph, choose(inks));
                box(xx + 9 + i * 10, by - ph + 3, pw - 3, 2, '#d0b998');
              }
              box(xx, by, 167, 4, '#474c48');
              box(xx, by + 1, 167, 1, '#c2af8c');
            }
          }
          for (let k = 0; k < 3; k++) {
            const xx = 70 + k * 355;
            box(xx, 235, 154, 49, shade);
            box(xx - 6, 230, 167, 7, '#d4b68f');
            box(xx + 85, 211, 38, 18, '#575c59');
            box(xx + 87, 213, 29, 7, '#829591');
          }
        }
        for (let i = 0; i < 4; i++) {
          const x = i * 256;
          box(x + 35, 48, 114, 4, '#cab994');
          box(x + 39, 49, 106, 2, '#f3d9ac');
          c.fillStyle = '#c2d6e21a';
          c.beginPath();
          c.moveTo(x + 115, 0);
          c.lineTo(x + 143, 0);
          c.lineTo(x + 29, h);
          c.lineTo(x, h);
          c.fill();
        }
        const gloss = c.createLinearGradient(0, 0, w, h);
        gloss.addColorStop(0, '#192e433c');
        gloss.addColorStop(0.42, '#52708414');
        gloss.addColorStop(0.8, '#22364b29');
        gloss.addColorStop(1, '#182a3a47');
        c.fillStyle = gloss;
        c.fillRect(0, 0, w, h);
        for (let j = 0; j < 4; j++) {
          box(j * 256, 0, 5, h, '#384246');
          box(j * 256 + 5, 0, 2, h, '#79807c');
        }
        box(0, 65, w, 5, '#41494b');
        box(0, 70, w, 2, '#92948a');
        grain(c, w, h, 14000, 0.043);
        if (kind === 1 || kind === 2) {
          box(830, 81, 106, 43, '#304349');
          c.strokeStyle = '#b78475';
          c.lineWidth = 1.4;
          c.strokeRect(834, 85, 98, 35);
          c.textAlign = 'center';
          c.font = 'italic 700 28px "Barlow Condensed",Arial';
          c.fillStyle = '#f0ab92';
          c.fillText('OPEN', 883, 112);
        }
      },
      true,
    ),
  });
}

export function makeArt(renderer, scene) {
  const road = diffuse(
    canvasTexture(
      512,
      512,
      (c, w, h) => {
        const image = c.createImageData(w, h);
        for (let y = 0; y < h; y++)
          for (let x = 0; x < w; x++) {
            const value =
                (rng() + rng() - 1) * 17 +
                2.7 * Math.sin(x * 0.0245 + Math.sin(y * 0.01227) * 2) +
                1.4 * Math.cos(x * 0.01227 - y * 0.0368),
              i = (y * w + x) * 4;
            image.data[i] = 60 + value;
            image.data[i + 1] = 68 + value;
            image.data[i + 2] = 80 + value;
            image.data[i + 3] = 255;
          }
        c.putImageData(image, 0, 0);
        for (let i = 0; i < 13; i++) {
          c.strokeStyle = `rgba(26,30,39,${0.17 + rng() * 0.16})`;
          c.lineWidth = 0.55 + rng() * 0.5;
          let x = rng() * w,
            y = rng() * h;
          c.beginPath();
          c.moveTo(x, y);
          for (let j = 0; j < 5; j++) {
            x += rng() * 17 - 8;
            y += rng() * 12;
            c.lineTo(x, y);
          }
          c.stroke();
        }
        for (let i = 0; i < 65; i++) {
          c.fillStyle = `rgba(144,154,168,${rng() * 0.055})`;
          c.fillRect(rng() * w, rng() * h, 2 + rng() * 11, 0.6);
        }
      },
      true,
    ),
  );
  const paving = diffuse(
    canvasTexture(
      256,
      256,
      (c, w, h) => {
        c.fillStyle = '#898587';
        c.fillRect(0, 0, w, h);
        for (let i = 0; i < 4; i++)
          for (let j = 0; j < 4; j++) {
            c.fillStyle = `rgba(177,168,155,${rng() * 0.3})`;
            c.fillRect(i * 64 + 1, j * 64 + 1, 62, 62);
            c.fillStyle = '#4e4f596e';
            c.fillRect(i * 64, j * 64, 64, 1.4);
            c.fillRect(i * 64, j * 64, 1.3, 64);
          }
        grain(c, w, h, 16000, 0.075);
      },
      true,
    ),
  );
  const shopglass = [0, 1, 2, 3].map((kind) => {
    const material = shopWindow(kind);
    material.userData.shopWindows = true;
    return material;
  });
  const glowTex = canvasTexture(128, 128, (c, w, h) => {
    const g = c.createRadialGradient(64, 64, 0, 64, 64, 64);
    g.addColorStop(0, 'rgba(255,255,255,.86)');
    g.addColorStop(0.26, 'rgba(255,255,255,.49)');
    g.addColorStop(0.62, 'rgba(255,255,255,.13)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    c.fillStyle = g;
    c.fillRect(0, 0, w, h);
  });
  const pool = new THREE.MeshBasicMaterial({
    map: glowTex,
    vertexColors: true,
    transparent: true,
    opacity: 0.4,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const shadow = new THREE.MeshBasicMaterial({
    map: glowTex,
    vertexColors: true,
    transparent: true,
    opacity: 0.85,
    depthWrite: false,
  });
  const reflections = new THREE.MeshBasicMaterial({
    vertexColors: true,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    opacity: 0.3,
    map: canvasTexture(128, 256, (c, w, h) => {
      for (let i = 0; i < 1200; i++) {
        const y = rng(),
          x = (rng() + rng() + rng()) / 3,
          a = Math.sin(y * Math.PI) * (1 - Math.abs(x - 0.5) * 2);
        c.fillStyle = `rgba(255,255,255,${a * rng() * 0.52})`;
        c.fillRect(x * w - 6, y * h, 2 + rng() * 17, 0.5 + rng() * 1.8);
      }
    }),
  });
  const headlight = new THREE.MeshBasicMaterial({
    vertexColors: true,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    opacity: 0.7,
    map: canvasTexture(128, 256, (c, w, h) => {
      const im = c.createImageData(w, h);
      for (let y = 0; y < h; y++)
        for (let x = 0; x < w; x++) {
          const t = 1 - y / h,
            width = 0.09 + 0.84 * t;
          const s = (Math.abs(x / w - 0.5) * 2) / width;
          const a = Math.max(0, 1 - s * s) * Math.min(1, t * 18) * Math.pow(1 - t, 1.8);
          const k = (y * w + x) * 4;
          im.data[k] = 255;
          im.data[k + 1] = 246;
          im.data[k + 2] = 218;
          im.data[k + 3] = 255 * a;
        }
      c.putImageData(im, 0, 0);
    }),
  });
  const autoGlass = new THREE.MeshPhysicalMaterial({
    vertexColors: true,
    roughness: 0.21,
    metalness: 0.29,
    clearcoat: 1,
    clearcoatRoughness: 0.1,
    map: canvasTexture(256, 256, (c, w, h) => {
      const g = c.createLinearGradient(0, 0, 0, h);
      g.addColorStop(0, '#718093');
      g.addColorStop(0.33, '#627485');
      g.addColorStop(0.52, '#4e6173');
      g.addColorStop(0.68, '#344757');
      g.addColorStop(1, '#263543');
      c.fillStyle = g;
      c.fillRect(0, 0, w, h);
      for (let i = 0; i < 19; i++) {
        const x = i * 15 + rng() * 5,
          y = 102 + Math.sin(i * 0.8) * 18 + rng() * 28;
        c.fillStyle = '#293c4c6e';
        c.fillRect(x, y, 15 + rng() * 7, h - y);
        for (let j = 0; j < 6; j++) {
          c.fillStyle = rng() > 0.58 ? '#d5bb9244' : '#8497ab38';
          c.fillRect(x + rng() * 8, y + 5 + j * 8, 3, 2);
        }
      }
      c.fillStyle = '#adbed012';
      c.beginPath();
      c.moveTo(20, 0);
      c.lineTo(91, 0);
      c.lineTo(180, 256);
      c.lineTo(155, 256);
      c.fill();
    }),
  });
  autoGlass.userData.breakableGlass = 'quad';
  const env = canvasTexture(512, 256, (c, w, h) => {
    const gr = c.createLinearGradient(0, 0, 0, h);
    gr.addColorStop(0, '#879cc3');
    gr.addColorStop(0.42, '#c7bac8');
    gr.addColorStop(0.51, '#ffcfac');
    gr.addColorStop(0.57, '#8e8490');
    gr.addColorStop(1, '#414858');
    c.fillStyle = gr;
    c.fillRect(0, 0, w, h);
    for (let i = 0; i < 70; i++) {
      const x = rng() * w,
        y = 78 + rng() * 41;
      c.fillStyle = choose(['#414d64', '#55546b', '#5b6274']);
      c.fillRect(x, y, 7 + rng() * 14, 147 - y);
      for (let j = 0; j < 7; j++) {
        c.fillStyle = choose(['#d0af8c', '#9da7b4', '#777e90']);
        c.fillRect(x + 1 + rng() * 5, y + 4 + rng() * 29, 2, 2);
      }
    }
    for (let i = 0; i < 16; i++) {
      c.fillStyle = choose(['#ffdbb0', '#d3cadd', '#97cdd5']);
      c.fillRect(rng() * w, 126 + rng() * 12, 6 + rng() * 22, 2 + rng() * 2);
    }
  });
  env.mapping = THREE.EquirectangularReflectionMapping;
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromEquirectangular(env).texture;
  scene.environmentIntensity = 0.91;
  pmrem.dispose();
  env.dispose();
  return {
    road,
    paving,
    shopglass,
    autoGlass,
    pool,
    shadow,
    reflections,
    headlight,
    signs: makeSigns(),
    facades: ['brick', 'stone', 'slate', 'umber', 'glass'].map(makeFacade),
  };
}

export function addSky(scene) {
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(850, 48, 24),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: {
        horizon: { value: new THREE.Color('#f0b09e') },
        mid: { value: new THREE.Color('#9890b3') },
        high: { value: new THREE.Color('#465e86') },
        top: { value: new THREE.Color('#263954') },
      },
      vertexShader:
        'varying vec3 dir; void main(){dir=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
      fragmentShader: `varying vec3 dir; uniform vec3 horizon,mid,high,top;
      float hash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
      float noise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+1.),f.x),f.y);}
      void main(){vec3 d=normalize(dir);float y=max(d.y,0.);vec3 c=mix(horizon,mid,smoothstep(-.05,.20,y));c=mix(c,high,smoothstep(.12,.48,y));c=mix(c,top,smoothstep(.44,.94,y));
      vec2 p=d.xz/max(.06,y+.06)*vec2(2.4,6.);float n=noise(p)*.60+noise(p*2.7)*.28+noise(p*6.4)*.12;c=mix(c,mid*.8,smoothstep(.50,.75,n)*.34*(1.-smoothstep(.2,.6,y)));
      vec3 moon=normalize(vec3(.015,.25,-1.));float m=length(d-moon);c+=vec3(.18,.14,.12)*exp(-m*34.);c=mix(c,vec3(1.,.86,.72),1.-smoothstep(.013,.015,m));
      gl_FragColor=vec4(c,1.);\n#include <colorspace_fragment>\n}`,
    }),
  );
  sky.renderOrder = -10;
  scene.add(sky);
  scene.fog = new THREE.Fog(0xa696a5, 43, 373);
  scene.add(new THREE.HemisphereLight(0xcfd9f8, 0x63565f, 1.22));
  const key = new THREE.DirectionalLight(0xffc399, 2.14);
  key.castShadow = true;
  key.shadow.mapSize.set(1536, 1536);
  Object.assign(key.shadow.camera, { left: -36, right: 36, top: 36, bottom: -36, near: 1, far: 150 });
  key.shadow.camera.updateProjectionMatrix();
  key.shadow.bias = -0.00026;
  key.shadow.normalBias = 0.035;
  key.shadow.radius = 1.6;
  scene.add(key, key.target);
  const fill = new THREE.DirectionalLight(0x98b3df, 0.68);
  fill.position.set(45, 27, 65);
  scene.add(fill);
  return (p) => {
    key.target.position.set(p.x, 0, p.z - 10);
    key.position.set(p.x - 42, 62, p.z + 12);
  };
}
