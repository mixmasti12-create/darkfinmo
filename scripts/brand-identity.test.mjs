import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const readText = (path) => readFile(path, "utf8");

const [
  navigation, html, manifest, foreground, adaptiveIcon, legacyIcon,
  webIcon, androidIcon,
] = await Promise.all([
  readText("src/navigation.tsx"),
  readText("index.html"),
  readText("android/app/src/main/AndroidManifest.xml"),
  readText("android/app/src/main/res/drawable/ic_launcher_foreground.xml"),
  readText("android/app/src/main/res/mipmap-anydpi-v26/ic_launcher.xml"),
  readText("android/app/src/main/res/mipmap/ic_launcher.xml"),
  readFile("src/darkfinmo-brand-icon.webp"),
  readFile("android/app/src/main/res/drawable-nodpi/darkfinmo_brand_icon.webp"),
]);

test("web navigation and browser tab use the shared master artwork and wordmark", () => {
  assert.match(navigation, /darkfinmo-brand-icon\.webp/);
  assert.match(navigation, /className="brandmark-image"/);
  assert.match(navigation, /borderRadius: "8px"/);
  assert.match(navigation, /className="brandname-accent">Mo/);
  assert.match(navigation, /Intelligent Finance OS/);
  assert.match(html, /rel="icon" type="image\/webp" href="\.\/src\/darkfinmo-brand-icon\.webp"/);
  assert.match(html, /DarkFinMo — Intelligent Finance OS/);
  assert.match(html, /\\.brandmark-image\\{[^}]*border-radius:8px;filter:none\\}/);
});

test("Android launcher and web app ship byte-identical master icon artwork", () => {
  assert.match(manifest, /android:icon="@mipmap\/ic_launcher"/);
  assert.match(manifest, /android:roundIcon="@mipmap\/ic_launcher"/);
  assert.match(adaptiveIcon, /@drawable\/ic_launcher_foreground/);
  assert.match(legacyIcon, /@drawable\/ic_launcher_foreground/);
  assert.match(foreground, /@drawable\/darkfinmo_brand_icon/);
  assert.equal(webIcon.subarray(0, 4).toString("ascii"), "RIFF");
  assert.equal(webIcon.subarray(8, 12).toString("ascii"), "WEBP");
  assert.deepEqual(androidIcon, webIcon);
});
