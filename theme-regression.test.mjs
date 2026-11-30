import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

const root = dirname(fileURLToPath(import.meta.url));
const htmlPath = join(root, "index.html");
const html = await readFile(htmlPath, "utf8");

function toHsl(hex) {
  const value = hex.slice(1);
  const channels = [0, 2, 4].map((offset) => Number.parseInt(value.slice(offset, offset + 2), 16) / 255);
  const [r, g, b] = channels;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const delta = max - min;
  const lightness = (max + min) / 2;
  let hue = 0;
  let saturation = 0;

  if (delta !== 0) {
    saturation = delta / (1 - Math.abs(2 * lightness - 1));
    if (max === r) hue = 60 * (((g - b) / delta) % 6);
    else if (max === g) hue = 60 * ((b - r) / delta + 2);
    else hue = 60 * ((r - g) / delta + 4);
    if (hue < 0) hue += 360;
  }

  return {
    hue,
    saturation: saturation * 100,
    lightness: lightness * 100,
  };
}


function functionalColorToHsl(name, value) {
  const parts = value.split(/[,/\\s]+/).filter(Boolean);
  if (parts.length < 3) return null;

  if (name.startsWith("rgb")) {
    const channels = parts.slice(0, 3).map((part) => {
      const number = Number.parseFloat(part);
      return part.endsWith("%") ? number * 2.55 : number;
    });
    if (!channels.every(Number.isFinite)) return null;
    const [r, g, b] = channels.map((channel) => channel / 255);
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    const delta = max - min;
    const lightness = (max + min) / 2;
    let hue = 0;
    let saturation = 0;

    if (delta !== 0) {
      saturation = delta / (1 - Math.abs(2 * lightness - 1));
      if (max === r) hue = 60 * (((g - b) / delta) % 6);
      else if (max === g) hue = 60 * ((b - r) / delta + 2);
      else hue = 60 * ((r - g) / delta + 4);
      if (hue < 0) hue += 360;
    }
    return { hue, saturation: saturation * 100, lightness: lightness * 100 };
  }

  const hue = Number.parseFloat(parts[0]);
  const saturation = Number.parseFloat(parts[1]);
  const lightness = Number.parseFloat(parts[2]);
  if (![hue, saturation, lightness].every(Number.isFinite)) return null;
  return { hue: ((hue % 360) + 360) % 360, saturation, lightness };
}

async function readThemeStyles(filePath) {
  const source = await readFile(filePath, "utf8");
  if (filePath !== htmlPath) return source;
  return [...source.matchAll(/<style\\b[^>]*>([\\s\\S]*?)<\\/style>/gi)]
    .map((match) => match[1])
    .join("\\n");
}
\nasync function getThemeFiles() {
  const srcEntries = await readdir(join(root, "src"), { withFileTypes: true });
  const cssFiles = srcEntries
    .filter((entry) => entry.isFile() && entry.name.toLowerCase().endsWith(".css"))
    .map((entry) => join(root, "src", entry.name));
  return [htmlPath, ...cssFiles];
}

test("Midnight Cobalt source has no saturated green or teal theme colors", async () => {
  const violations = [];

  for (const filePath of await getThemeFiles()) {
    const source = await readFile(filePath, "utf8");
    for (const match of source.matchAll(/#[0-9a-f]{6}(?![0-9a-f])/gi)) {
      const color = match[0].toLowerCase();
      const { hue, saturation, lightness } = toHsl(color);
      if (hue >= 75 && hue <= 190 && saturation >= 20 && lightness >= 10 && lightness <= 90) {
        violations.push({ file: relative(root, filePath), color, hue: Math.round(hue) });
      }
    }
  }

  assert.deepEqual(violations, [], "Replace green/teal theme accents with the approved cobalt palette");
});


test("Midnight Cobalt CSS functions and named colors do not reintroduce green or teal accents", async () => {
  const violations = [];
  const namedGreenColors = /\\b(?:green|lime|teal|seagreen|springgreen|chartreuse|olive|aquamarine|darkcyan|forestgreen|mediumseagreen|lightgreen)\\b/i;
  const colorDeclarations = /(?:^|[;{}])\\s*(?:color|background(?:-color)?|border(?:-[\\w-]+)?-color|fill|stroke|box-shadow)\\s*:\\s*([^;}]+)/gim;

  for (const filePath of await getThemeFiles()) {
    const source = (await readThemeStyles(filePath)).replace(/\\/\\*[\\s\\S]*?\\*\\//g, "");

    for (const match of source.matchAll(/\\b(rgba?|hsla?)\\(\\s*([^)]*)\\)/gi)) {
      const color = functionalColorToHsl(match[1].toLowerCase(), match[2]);
      if (color && color.hue >= 75 && color.hue <= 190 &&
        color.saturation >= 20 && color.lightness >= 10 && color.lightness <= 90) {
        violations.push({ file: relative(root, filePath), value: match[0] });
      }
    }

    for (const match of source.matchAll(colorDeclarations)) {
      if (namedGreenColors.test(match[1])) {
        violations.push({ file: relative(root, filePath), value: match[1].trim() });
      }
    }
  }

  assert.deepEqual(violations, [], "Use cobalt for interface accents instead of green/teal CSS colors");
});

test("dark and light navigation accents remain cobalt", () => {
  assert.match(html, /--mint:#74a0e3/i, "dark-mode primary accent should remain cobalt blue");
  assert.match(html, /\.light\{[^}]*--mint:#08377d/i, "light-mode primary accent should remain deep cobalt");
  assert.match(html, /\.nav button\.active\{[^}]*border-color:#385a91/i, "dark active navigation border should remain cobalt");
  assert.match(
    html,
    /\.nav button\.active \.ico\s*\{\s*color:#87b0ee !important;background:#243a5e !important;/i,
    "dark active navigation icon should use the cobalt surface",
  );
  assert.match(html, /\.light \.nav button\.active \{[^}]*border-color:#b7c7df/i, "light active navigation should retain its blue border");
});
