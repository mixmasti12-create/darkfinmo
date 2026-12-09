import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
const manifest = read("../android/app/src/main/AndroidManifest.xml");
const theme = read("../android/app/src/main/res/values/styles.xml");
const launcher = read("../android/app/src/main/res/drawable/ic_launcher_foreground.xml");
const activity = read("../android/app/src/main/java/com/darkfinmo/mobile/MainActivity.java");
const webIcon = read("../src/darkfinmo-app-icon.svg");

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

test("AS adaptive launcher mark is high-contrast and stays within the central icon canvas", () => {
  assert.match(launcher, /android:viewportWidth="108"/);
  assert.match(launcher, /android:viewportHeight="108"/);
  assert.match(launcher, /android:fillColor="#FFFFFF"/);
  assert.match(launcher, /android:fillColor="#B84CFF"/);
  assert.match(launcher, /M54,19 A35,35 0,1 0,54 89/);
  assert.match(launcher, /H64 C68,81 70,80 70,78/);
  assert.match(launcher, /M68,34 L82,22/);
  assert.match(webIcon, /viewBox="0 0 512 512"/);
  assert.match(webIcon, /DarkFinMo AS finance icon/);
});
