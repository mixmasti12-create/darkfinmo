import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const read = (path, encoding) => readFile(path, encoding);

const [navigation, html, manifest, foreground, adaptiveIcon, legacyIcon] = await Promise.all([
  read("src/navigation.tsx", "utf8"),
  read("index.html", "utf8"),
  read("android/app/src/main/AndroidManifest.xml", "utf8"),
  read("android/app/src/main/res/drawable/ic_launcher_foreground.xml", "utf8"),
  read("android/app/src/main/res/mipmap-anydpi-v26/ic_launcher.xml", "utf8"),
  read("android/app/src/main/res/mipmap/ic_launcher.xml", "utf8"),
]);

test("DarkFinMo uses the AS brand icon for the web navigation and browser tab", () => {
  assert.match(navigation, /darkfinmo-app-icon\.svg/);
  assert.match(navigation, /className="brandmark-image"/);
  assert.match(html, /rel="icon"[^>]+darkfinmo-app-icon\.svg/);
});

test("Android launcher icon uses the coordinated DarkFinMo AS mark", () => {
  assert.match(manifest, /android:icon="@mipmap\/ic_launcher"/);
  assert.match(manifest, /android:roundIcon="@mipmap\/ic_launcher"/);
  assert.match(adaptiveIcon, /@drawable\/ic_launcher_foreground/);
  assert.match(legacyIcon, /@drawable\/ic_launcher_foreground/);
  assert.match(foreground, /#FFFFFF/);
  assert.match(foreground, /#B34CFF/);
  assert.match(foreground, /#2BDFFF/);
});
