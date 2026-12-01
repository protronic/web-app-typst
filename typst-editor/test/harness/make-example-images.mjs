#!/usr/bin/env node
// Draws the placeholder pictures of ../examples (stand-ins for the photos and
// the screenshot a real work instruction would contain) and renders them with
// Chromium: photos as 1600x1200 JPEG, the screenshot as PNG.
//
//   node test/harness/make-example-images.mjs
//
// Replace the files in the `bilder/` folders with real photos at any time;
// the documents only refer to the file names.
import {mkdirSync, writeFileSync} from 'node:fs';
import {dirname, join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {chromium} from 'playwright-core';

const examplesDir = resolve(dirname(fileURLToPath(import.meta.url)), '../../../examples');

const INK = '#2b3a42';
const STEEL = '#b9c2c8';
const ACCENT = '#0b4f6c';
const WIRES = {
  br: '#7a4a21',
  bl: '#1f5fbf',
  sw: '#22272b',
  rt: '#c62828',
  gr: '#8b959c',
  ws: '#f2f2f2',
};

// Photo-like backdrop with the placeholder tag in the corner.
function photo(inner, {w = 1600, h = 1200, bench = '#cfd6da'} = {}) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"
    font-family="DejaVu Sans, Arial, sans-serif">
  <defs>
    <radialGradient id="bg" cx="50%" cy="42%" r="75%">
      <stop offset="0" stop-color="#eef1f3"/><stop offset="0.7" stop-color="${bench}"/><stop offset="1" stop-color="#a9b3b9"/>
    </radialGradient>
    <linearGradient id="metal" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#dfe4e7"/><stop offset="0.5" stop-color="${STEEL}"/><stop offset="1" stop-color="#98a3aa"/>
    </linearGradient>
    <linearGradient id="copper" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#f0b27a"/><stop offset="1" stop-color="#b9692c"/>
    </linearGradient>
    <pattern id="gy" width="36" height="36" patternUnits="userSpaceOnUse" patternTransform="rotate(40)">
      <rect width="36" height="36" fill="#3f9b3f"/><rect width="18" height="36" fill="#f2d21b"/>
    </pattern>
    <filter id="shadow" x="-10%" y="-10%" width="120%" height="130%">
      <feDropShadow dx="0" dy="10" stdDeviation="12" flood-color="#000" flood-opacity="0.25"/>
    </filter>
  </defs>
  <rect width="${w}" height="${h}" fill="url(#bg)"/>
  ${inner}
  <g transform="translate(${w - 400},${h - 70})">
    <rect width="372" height="44" rx="6" fill="#000" opacity="0.45"/>
    <text x="186" y="30" text-anchor="middle" font-size="22" fill="#fff">Platzhalter – Foto folgt</text>
  </g>
</svg>`;
}

const screw = (x, y, r = 16) =>
  `<circle cx="${x}" cy="${y}" r="${r}" fill="url(#metal)" stroke="${INK}" stroke-width="3"/>
   <line x1="${x - r * 0.6}" y1="${y - r * 0.6}" x2="${x + r * 0.6}" y2="${y + r * 0.6}" stroke="${INK}" stroke-width="3"/>`;

function dinRail(x, y, w) {
  let slots = '';
  for (let sx = x + 40; sx < x + w - 60; sx += 70) {
    slots += `<rect x="${sx}" y="${y + 24}" width="36" height="14" rx="7" fill="#6f7b83"/>`;
  }
  return `<rect x="${x}" y="${y}" width="${w}" height="62" fill="url(#metal)" stroke="${INK}" stroke-width="4"/>
    <line x1="${x}" y1="${y + 12}" x2="${x + w}" y2="${y + 12}" stroke="#fff" stroke-width="2" opacity="0.7"/>
    <line x1="${x}" y1="${y + 50}" x2="${x + w}" y2="${y + 50}" stroke="#6f7b83" stroke-width="2"/>${slots}`;
}

function duct(x, y, w) {
  let teeth = '';
  for (let tx = x + 14; tx < x + w - 10; tx += 28) {
    teeth += `<line x1="${tx}" y1="${y}" x2="${tx}" y2="${y + 26}" stroke="#7d8890" stroke-width="5"/>`;
  }
  return `<rect x="${x}" y="${y}" width="${w}" height="84" fill="#aeb8bf" stroke="${INK}" stroke-width="4"/>
    <rect x="${x}" y="${y + 26}" width="${w}" height="58" fill="#c3ccd2" stroke="${INK}" stroke-width="2"/>${teeth}`;
}

const gland = (x, y) =>
  `<polygon points="${x - 52},${y} ${x - 26},${y - 45} ${x + 26},${y - 45} ${x + 52},${y} ${x + 26},${y + 45} ${x - 26},${y + 45}"
     fill="#8f9aa2" stroke="${INK}" stroke-width="4"/>
   <circle cx="${x}" cy="${y}" r="26" fill="#39464e" stroke="${INK}" stroke-width="3"/>`;

function enclosure(inner) {
  return `<g filter="url(#shadow)">
    <rect x="250" y="110" width="1100" height="930" rx="44" fill="#d5dbdf" stroke="${INK}" stroke-width="6"/>
  </g>
  <rect x="320" y="180" width="960" height="760" rx="14" fill="#f3f5f6" stroke="#84919a" stroke-width="3"/>
  ${screw(292, 152, 18)}${screw(1308, 152, 18)}${screw(292, 998, 18)}${screw(1308, 998, 18)}
  ${dinRail(380, 380, 840)}
  ${duct(380, 640, 840)}
  ${gland(600, 990)}${gland(800, 990)}${gland(1000, 990)}
  <circle cx="400" cy="880" r="20" fill="#d9b93a" stroke="${INK}" stroke-width="4"/>
  <g stroke="${INK}" stroke-width="4" fill="none">
    <line x1="440" y1="866" x2="440" y2="894"/><line x1="450" y1="872" x2="450" y2="888"/><line x1="460" y1="877" x2="460" y2="883"/>
  </g>
  ${inner}`;
}

// Front view of the controller; (x, y) is the top left corner.
function controller(x, y, {w = 420, h = 380, label = true} = {}) {
  const terminals = (ty) => {
    let out = `<rect x="${x + 20}" y="${ty}" width="${w - 40}" height="58" rx="6" fill="#3f8f4f" stroke="${INK}" stroke-width="3"/>`;
    const n = 8;
    const step = (w - 80) / (n - 1);
    for (let i = 0; i < n; i++) out += screw(x + 40 + i * step, ty + 29, 13);
    return out;
  };
  const small = h < 400;
  const leds = [
    ['PWR', '#35c24a'],
    ['RUN', '#35c24a'],
    ['ERR', '#5b3030'],
  ]
    .map(
      ([name, color], i) =>
        `<circle cx="${x + 60 + i * 70}" cy="${y + 150}" r="11" fill="${color}" stroke="${INK}" stroke-width="2"/>
         <text x="${x + 60 + i * 70}" y="${y + 184}" font-size="${small ? 14 : 17}" text-anchor="middle" fill="${INK}">${name}</text>`,
    )
    .join('');
  return `<g filter="url(#shadow)"><rect x="${x}" y="${y}" width="${w}" height="${h}" rx="16" fill="#eceff1" stroke="${INK}" stroke-width="5"/></g>
    ${terminals(y + 18)}${terminals(y + h - 76)}
    <rect x="${x + 24}" y="${y + 96}" width="${w - 48}" height="${h - 192}" rx="8" fill="#fafbfc" stroke="#8a969e" stroke-width="2"/>
    ${leds}
    <rect x="${x + w - 110}" y="${y + 138}" width="62" height="24" rx="12" fill="#39464e" stroke="${INK}" stroke-width="2"/>
    ${label ? `<text x="${x + w / 2}" y="${y + h - (small ? 96 : 118)}" font-size="${small ? 28 : 40}" font-weight="700" text-anchor="middle" fill="${ACCENT}">KS-24</text>` : ''}`;
}

const arrow = (x1, y1, x2, y2, color = ACCENT) => {
  const angle = Math.atan2(y2 - y1, x2 - x1);
  const head = 34;
  const a1 = angle + Math.PI - 0.45;
  const a2 = angle + Math.PI + 0.45;
  return `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${color}" stroke-width="12" stroke-linecap="round"/>
    <polygon points="${x2},${y2} ${x2 + head * Math.cos(a1)},${y2 + head * Math.sin(a1)} ${x2 + head * Math.cos(a2)},${y2 + head * Math.sin(a2)}" fill="${color}"/>`;
};

const wire = (d, color, width = 16) =>
  `<path d="${d}" fill="none" stroke="${INK}" stroke-width="${width + 5}" stroke-linecap="round"/>
   <path d="${d}" fill="none" stroke="${color}" stroke-width="${width}" stroke-linecap="round"/>`;

const images = {
  // 1 - empty enclosure with DIN rail, wiring duct, cable glands and PE stud
  'montage-steuerung/bilder/01-gehaeuse.jpg': photo(enclosure('')),

  // 2 - snapping the controller onto the rail, end clamps on both sides
  'montage-steuerung/bilder/02-hutschiene.jpg': photo(`
    ${dinRail(120, 560, 1360)}
    <g>
      <rect x="350" y="490" width="74" height="210" rx="8" fill="#e9ecee" stroke="${INK}" stroke-width="5"/>${screw(387, 595, 16)}
      <rect x="1176" y="490" width="74" height="210" rx="8" fill="#e9ecee" stroke="${INK}" stroke-width="5"/>${screw(1213, 595, 16)}
    </g>
    ${controller(450, 300, {w: 700, h: 600})}
    ${arrow(800, 110, 800, 270)}
    ${arrow(800, 1090, 800, 930)}
  `),

  // 3 - cable preparation: sheath removed, wires stripped, ferrules crimped
  'montage-steuerung/bilder/03-leitungen.jpg': photo(`
    <g filter="url(#shadow)">
      <rect x="-40" y="500" width="760" height="150" rx="75" fill="#4a555c" stroke="${INK}" stroke-width="6"/>
    </g>
    <rect x="660" y="500" width="60" height="150" rx="14" fill="#3a444a" stroke="${INK}" stroke-width="5"/>
    ${[
      ['M720 530 C 900 520, 1000 330, 1260 330', WIRES.br, 330],
      ['M720 560 C 920 560, 1040 470, 1260 470', WIRES.bl, 470],
      ['M720 590 C 920 590, 1040 660, 1260 660', WIRES.sw, 660],
      ['M720 620 C 900 630, 1000 800, 1260 800', 'url(#gy)', 800],
    ]
      .map(
        ([d, color, y]) => `${wire(d, color, 30)}
        <rect x="1250" y="${y - 22}" width="70" height="44" rx="6" fill="${color === 'url(#gy)' ? '#3f9b3f' : color}" stroke="${INK}" stroke-width="4"/>
        <rect x="1320" y="${y - 13}" width="120" height="26" rx="4" fill="url(#metal)" stroke="${INK}" stroke-width="3"/>`,
      )
      .join('')}
    <g stroke="${INK}" stroke-width="4" fill="none">
      <line x1="720" y1="930" x2="1320" y2="930"/><line x1="720" y1="905" x2="720" y2="955"/><line x1="1320" y1="905" x2="1320" y2="955"/>
      <line x1="1320" y1="250" x2="1440" y2="250"/><line x1="1320" y1="228" x2="1320" y2="272"/><line x1="1440" y1="228" x2="1440" y2="272"/>
    </g>
    <text x="1020" y="990" font-size="40" text-anchor="middle" fill="${INK}">60 mm</text>
    <text x="1380" y="215" font-size="40" text-anchor="middle" fill="${INK}">8 mm</text>
  `),

  // 4 - terminal work: X1 supply, X2 inputs, X3 outputs
  'montage-steuerung/bilder/04-klemmen.jpg': photo(`
    <g filter="url(#shadow)"><rect x="80" y="60" width="1440" height="330" rx="20" fill="#eceff1" stroke="${INK}" stroke-width="6"/></g>
    <text x="800" y="200" font-size="90" font-weight="700" text-anchor="middle" fill="${ACCENT}">KS-24</text>
    ${[
      ['X1', 130, ['L+', 'M', 'PE'], [WIRES.rt, WIRES.bl, 'url(#gy)']],
      ['X2', 540, ['DI1', 'DI2', 'DI3', 'DI4'], [WIRES.ws, WIRES.br, WIRES.gr, WIRES.sw]],
      ['X3', 1050, ['DO1', 'DO2', 'DO3', 'DO4'], [WIRES.ws, WIRES.br, WIRES.gr, WIRES.sw]],
    ]
      .map(([name, gx, labels, colors]) => {
        const width = labels.length * 100 + 20;
        let out = `<rect x="${gx}" y="300" width="${width}" height="250" rx="10" fill="#3f8f4f" stroke="${INK}" stroke-width="5"/>
          <text x="${gx + width / 2}" y="290" font-size="40" font-weight="700" text-anchor="middle" fill="${INK}">${name}</text>`;
        labels.forEach((label, i) => {
          const tx = gx + 60 + i * 100;
          out += `${screw(tx, 370, 26)}
            <rect x="${tx - 30}" y="430" width="60" height="100" rx="6" fill="#20282d" stroke="${INK}" stroke-width="3"/>
            <rect x="${tx - 14}" y="455" width="28" height="110" fill="url(#metal)" stroke="${INK}" stroke-width="3"/>
            ${wire(`M${tx} 570 C ${tx} 760, ${tx + (i - 1.5) * 18} 900, ${tx + (i - 1.5) * 30} 1230`, colors[i], 30)}
            <rect x="${tx - 21}" y="548" width="42" height="56" rx="6" fill="${colors[i] === 'url(#gy)' ? '#3f9b3f' : colors[i]}" stroke="${INK}" stroke-width="4"/>
            <text x="${tx}" y="660" font-size="30" font-weight="700" text-anchor="middle" fill="#fff" stroke="${INK}" stroke-width="6" paint-order="stroke">${label}</text>`;
        });
        return out;
      })
      .join('')}
    <g transform="rotate(-62 1410 372)" filter="url(#shadow)">
      <rect x="1410" y="362" width="250" height="20" fill="url(#metal)" stroke="${INK}" stroke-width="3"/>
      <rect x="1650" y="336" width="330" height="72" rx="30" fill="#d9822b" stroke="${INK}" stroke-width="5"/>
    </g>
  `),

  // 5 - finished: controller mounted, wires routed through the duct to the glands
  'montage-steuerung/bilder/05-fertig.jpg': photo(
    enclosure(`
      ${[
        [640, WIRES.rt, 600],
        [680, WIRES.bl, 600],
        [720, 'url(#gy)', 600],
        [790, WIRES.ws, 800],
        [830, WIRES.br, 800],
        [870, WIRES.gr, 800],
        [930, WIRES.ws, 1000],
        [970, WIRES.br, 1000],
        [1010, WIRES.sw, 1000],
      ]
        .map(([x, color, gx]) => wire(`M${x} 560 L ${x} 670 C ${x} 820, ${gx} 820, ${gx} 960`, color, 12))
        .join('')}
      ${duct(380, 640, 840)}
      ${controller(600, 250, {w: 440, h: 320})}
      <rect x="1080" y="300" width="150" height="56" rx="6" fill="#fff" stroke="${INK}" stroke-width="3"/>
      <text x="1155" y="339" font-size="30" font-weight="700" text-anchor="middle" fill="${INK}">–A1</text>
      ${[600, 800, 1000]
        .map(
          (x) => `<rect x="${x - 24}" y="1030" width="48" height="190" fill="#4a555c" stroke="${INK}" stroke-width="5"/>`,
        )
        .join('')}
      ${wire('M700 560 L 700 600 C 700 760, 420 700, 402 866', 'url(#gy)', 12)}
    `),
  ),

  // 6 - test setup: power supply, device under test, multimeter, laptop
  'pruefanleitung-kleinsteuerung/bilder/01-pruefaufbau.jpg': photo(
    `
    <rect x="0" y="930" width="1600" height="270" fill="#b08a5a"/>
    <line x1="0" y1="930" x2="1600" y2="930" stroke="${INK}" stroke-width="5"/>
    <g filter="url(#shadow)"><rect x="90" y="470" width="420" height="460" rx="14" fill="#e3e7ea" stroke="${INK}" stroke-width="6"/></g>
    <rect x="130" y="510" width="340" height="150" rx="8" fill="#10261b" stroke="${INK}" stroke-width="4"/>
    <text x="300" y="578" font-size="52" font-weight="700" text-anchor="middle" fill="#56e07a" font-family="DejaVu Sans Mono, monospace">24.0 V</text>
    <text x="300" y="638" font-size="44" text-anchor="middle" fill="#e0c356" font-family="DejaVu Sans Mono, monospace">0.05 A</text>
    <circle cx="200" cy="760" r="44" fill="#39464e" stroke="${INK}" stroke-width="4"/><circle cx="400" cy="760" r="44" fill="#39464e" stroke="${INK}" stroke-width="4"/>
    <circle cx="220" cy="870" r="22" fill="${WIRES.rt}" stroke="${INK}" stroke-width="4"/><circle cx="380" cy="870" r="22" fill="${WIRES.sw}" stroke="${INK}" stroke-width="4"/>
    ${wire('M220 870 C 220 1080, 560 1080, 640 760', WIRES.rt, 12)}
    ${wire('M380 870 C 380 1040, 600 1040, 680 760', WIRES.sw, 12)}
    <g filter="url(#shadow)"><rect x="560" y="720" width="480" height="210" rx="10" fill="#2f6f4a" stroke="${INK}" stroke-width="5"/></g>
    ${controller(620, 420, {w: 360, h: 320})}
    <g filter="url(#shadow)"><rect x="1150" y="130" width="300" height="430" rx="26" fill="#e2b020" stroke="${INK}" stroke-width="6"/></g>
    <rect x="1185" y="170" width="230" height="120" rx="8" fill="#c9d6c2" stroke="${INK}" stroke-width="4"/>
    <text x="1300" y="254" font-size="64" font-weight="700" text-anchor="middle" fill="${INK}" font-family="DejaVu Sans Mono, monospace">24.02</text>
    <circle cx="1300" cy="410" r="78" fill="#39464e" stroke="${INK}" stroke-width="5"/><line x1="1300" y1="410" x2="1300" y2="346" stroke="#fff" stroke-width="8" stroke-linecap="round"/>
    ${wire('M1260 560 C 1240 700, 1080 640, 960 500', WIRES.rt, 10)}
    ${wire('M1340 560 C 1340 760, 1100 700, 990 520', WIRES.sw, 10)}
    <g filter="url(#shadow)">
      <rect x="1120" y="640" width="400" height="250" rx="12" fill="#2b3a42" stroke="${INK}" stroke-width="6"/>
      <polygon points="1080,930 1560,930 1520,890 1120,890" fill="#c3ccd2" stroke="${INK}" stroke-width="5"/>
    </g>
    <rect x="1140" y="660" width="360" height="210" rx="4" fill="#f4f6f7"/>
    <rect x="1160" y="680" width="200" height="22" fill="${ACCENT}"/><rect x="1160" y="720" width="320" height="12" fill="#c9d3da"/>
    <rect x="1160" y="748" width="280" height="12" fill="#c9d3da"/><rect x="1160" y="776" width="300" height="12" fill="#c9d3da"/>
    <rect x="1160" y="812" width="110" height="34" rx="6" fill="#35a04a"/>
    ${wire('M1100 915 C 1040 990, 900 960, 880 740', '#e9ecee', 10)}
  `,
    {bench: '#d6dcdf'},
  ),

  // 7 - front panel with the status LEDs
  'pruefanleitung-kleinsteuerung/bilder/02-status-led.jpg': photo(`
    <g filter="url(#shadow)"><rect x="150" y="150" width="1300" height="880" rx="40" fill="#eceff1" stroke="${INK}" stroke-width="8"/></g>
    <text x="230" y="290" font-size="110" font-weight="700" fill="${ACCENT}">KS-24</text>
    <text x="1370" y="290" font-size="40" text-anchor="end" fill="#5b6670">24 V DC · 4 DI · 4 DO · 1 AI</text>
    ${[
      ['PWR', '#35c24a', true],
      ['RUN', '#35c24a', true],
      ['ERR', '#5b3030', false],
      ['COM', '#e0b23a', true],
    ]
      .map(
        ([name, color, on], i) => `
        ${on ? `<circle cx="${330 + i * 210}" cy="470" r="70" fill="${color}" opacity="0.25"/>` : ''}
        <circle cx="${330 + i * 210}" cy="470" r="40" fill="${color}" stroke="${INK}" stroke-width="5"/>
        <text x="${330 + i * 210}" y="590" font-size="48" font-weight="700" text-anchor="middle" fill="${INK}">${name}</text>`,
      )
      .join('')}
    ${['DI', 'DO']
      .map((group, row) =>
        [1, 2, 3, 4]
          .map(
            (n, i) => `
          <circle cx="${330 + i * 150}" cy="${740 + row * 130}" r="24" fill="${row === 0 && n < 3 ? '#35c24a' : '#3a474f'}" stroke="${INK}" stroke-width="4"/>
          <text x="${330 + i * 150}" y="${810 + row * 130}" font-size="32" text-anchor="middle" fill="${INK}">${group}${n}</text>`,
          )
          .join(''),
      )
      .join('')}
    <rect x="1110" y="720" width="230" height="80" rx="40" fill="#39464e" stroke="${INK}" stroke-width="5"/>
    <text x="1225" y="860" font-size="34" text-anchor="middle" fill="${INK}">USB-C</text>
  `),
};

// Screenshot of the diagnostics page served by the controller.
const screenshot = `<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="1000" viewBox="0 0 1600 1000"
    font-family="DejaVu Sans, Arial, sans-serif">
  <rect width="1600" height="1000" fill="#f3f5f7"/>
  <rect width="1600" height="76" fill="#dde2e6"/>
  <circle cx="36" cy="38" r="10" fill="#e06055"/><circle cx="68" cy="38" r="10" fill="#e3b341"/><circle cx="100" cy="38" r="10" fill="#57b85f"/>
  <rect x="150" y="16" width="1300" height="44" rx="22" fill="#fff" stroke="#c3ccd2"/>
  <text x="180" y="46" font-size="22" fill="#5b6670">ks24.local/diagnose</text>
  <rect y="76" width="1600" height="96" fill="${ACCENT}"/>
  <text x="48" y="138" font-size="40" font-weight="700" fill="#fff">KS-24 · Diagnose</text>
  <text x="1552" y="136" font-size="24" text-anchor="end" fill="#cfe2ea">verbunden über USB-C (WebSerial)</text>

  <g font-size="24" fill="${INK}">
    <rect x="48" y="210" width="480" height="330" rx="12" fill="#fff" stroke="#c9d3da"/>
    <text x="76" y="258" font-size="26" font-weight="700" fill="${ACCENT}">Gerät</text>
    ${[
      ['Typ', 'KS-24'],
      ['Seriennummer', '24-000123'],
      ['Hardware', 'Rev. C'],
      ['Firmware', '1.4.2'],
      ['Versorgung', '24,1 V'],
      ['Temperatur', '31 °C'],
    ]
      .map(
        ([key, value], i) => `<text x="76" y="${306 + i * 40}" fill="#5b6670">${key}</text>
        <text x="500" y="${306 + i * 40}" text-anchor="end" font-weight="700">${value}</text>`,
      )
      .join('')}

    <rect x="560" y="210" width="480" height="330" rx="12" fill="#fff" stroke="#c9d3da"/>
    <text x="588" y="258" font-size="26" font-weight="700" fill="${ACCENT}">Eingänge</text>
    ${[true, true, false, false]
      .map(
        (on, i) => `<text x="588" y="${312 + i * 54}">DI${i + 1}</text>
        <rect x="880" y="${284 + i * 54}" width="130" height="40" rx="20" fill="${on ? '#35a04a' : '#c9d3da'}"/>
        <text x="945" y="${312 + i * 54}" text-anchor="middle" font-weight="700" fill="${on ? '#fff' : '#5b6670'}">${on ? 'EIN' : 'AUS'}</text>`,
      )
      .join('')}

    <rect x="1072" y="210" width="480" height="330" rx="12" fill="#fff" stroke="#c9d3da"/>
    <text x="1100" y="258" font-size="26" font-weight="700" fill="${ACCENT}">Ausgänge</text>
    ${[true, false, false, false]
      .map(
        (on, i) => `<text x="1100" y="${312 + i * 54}">DO${i + 1}</text>
        <rect x="1410" y="${284 + i * 54}" width="96" height="40" rx="20" fill="${on ? ACCENT : '#c9d3da'}"/>
        <circle cx="${on ? 1486 : 1430}" cy="${304 + i * 54}" r="15" fill="#fff"/>`,
      )
      .join('')}

    <rect x="48" y="572" width="992" height="180" rx="12" fill="#fff" stroke="#c9d3da"/>
    <text x="76" y="620" font-size="26" font-weight="700" fill="${ACCENT}">Analogeingang AI1</text>
    <rect x="76" y="660" width="760" height="28" rx="14" fill="#e3e8ec"/>
    <rect x="76" y="660" width="381" height="28" rx="14" fill="${ACCENT}"/>
    <text x="1010" y="686" text-anchor="end" font-size="40" font-weight="700">5,02 V</text>
    <text x="76" y="726" font-size="20" fill="#5b6670">0 V</text><text x="836" y="726" text-anchor="end" font-size="20" fill="#5b6670">10 V</text>

    <rect x="1072" y="572" width="480" height="180" rx="12" fill="#fff" stroke="#c9d3da"/>
    <text x="1100" y="620" font-size="26" font-weight="700" fill="${ACCENT}">Selbsttest</text>
    <rect x="1100" y="642" width="424" height="52" rx="8" fill="${ACCENT}"/>
    <text x="1312" y="677" text-anchor="middle" font-weight="700" fill="#fff">Selbsttest starten</text>
    <circle cx="1114" cy="724" r="12" fill="#35a04a"/><text x="1138" y="732" fill="#2c7a3b" font-weight="700">bestanden</text>
    <text x="1524" y="732" text-anchor="end" font-size="20" fill="#5b6670">heute, 09:41</text>

    <rect x="48" y="784" width="1504" height="170" rx="12" fill="#fff" stroke="#c9d3da"/>
    <text x="76" y="832" font-size="26" font-weight="700" fill="${ACCENT}">Meldungen</text>
    <text x="76" y="876" font-family="DejaVu Sans Mono, monospace" font-size="22" fill="#5b6670">09:41:07  Selbsttest gestartet</text>
    <text x="76" y="910" font-family="DejaVu Sans Mono, monospace" font-size="22" fill="#5b6670">09:41:09  RAM, Flash, Eingänge, Ausgänge, Analogteil: OK</text>
  </g>
</svg>`;

const browser = await chromium.launch({
  executablePath: process.env.HARNESS_CHROMIUM ?? '/opt/pw-browsers/chromium',
});
try {
  const render = async (file, svg, width, height) => {
    const page = await browser.newPage({viewport: {width, height}, deviceScaleFactor: 1});
    await page.setContent(`<body style="margin:0">${svg}</body>`);
    const target = join(examplesDir, file);
    mkdirSync(dirname(target), {recursive: true});
    const jpeg = file.endsWith('.jpg');
    writeFileSync(
      target,
      await page.screenshot({type: jpeg ? 'jpeg' : 'png', ...(jpeg ? {quality: 84} : {})}),
    );
    await page.close();
    console.log(file);
  };
  for (const [file, svg] of Object.entries(images)) await render(file, svg, 1600, 1200);
  await render('pruefanleitung-kleinsteuerung/bilder/03-diagnose.png', screenshot, 1600, 1000);
} finally {
  await browser.close();
}
