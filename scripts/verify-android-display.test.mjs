import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
const manifest = read("../android/app/src/main/AndroidManifest.xml");
const theme = read("../android/app/src/main/res/values/styles.xml");
const launcher = read("../android/app/src/main/res/drawable/ic_launcher_foreground.xml");
const activity = read("../android/app/src/main/java/com/darkfinmo/mobile/MainActivity.java");
const webIcon = readFileSync(new URL("../src/darkfinmo-brand-icon.webp", import.meta.url));
const androidIcon = readFileSync(new URL("../android/app/src/main/res/drawable-nodpi/darkfinmo_brand_icon.webp", import.meta.url));

test("Android companion remains portrait on phone screens", () => {
  assert.match(manifest, /android:screenOrientation="portrait"/);
  assert.match(manifest, /android:configChanges="keyboardHidden\|orientation\|screenSize"/);
});

test("Android launch surface uses the same deep navy identity as DarkFinMo", () => {
  assert.match(theme, /android:windowBackground">#080D2B/);
  assert.match(theme, /android:statusBarColor">#080D2B/);
  assert.match(theme, /android:navigationBarColor">#080D2B/);
  assert.match(activity, /getWindow\(\)\.setStatusBarColor\(appSurface\)/);
  assert.match(activity, /getWindow\(\)\.setNavigationBarColor\(appSurface\)/);
  assert.match(activity, /webView\.setBackgroundColor\(Color\.rgb\(8, 13, 43\)\)/);
  assert.doesNotMatch(activity, /getWindow\(\)\.setStatusBarColor\(Color\.WHITE\)/);
});

test("Android and web use the exact same luminous AS master mark", () => {
  assert.match(launcher, /@drawable\/darkfinmo_brand_icon/);
  assert.equal(webIcon.subarray(0, 4).toString("ascii"), "RIFF");
  assert.equal(webIcon.subarray(8, 12).toString("ascii"), "WEBP");
  assert.deepEqual(androidIcon, webIcon);
});
