// v1.2.68: after the reset mail's page an Android browser offers the way back into the app.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { ANDROID_PACKAGE, APP_SCHEME, backToAppUrl } from "../src/client/backToApp";

const android = "Mozilla/5.0 (Linux; Android 16; SM-F966B) AppleWebKit/537.36 Chrome/143.0 Mobile Safari/537.36";
const url = backToAppUrl(android, false, "https://pm.example.com/")!;
assert.equal(url, `intent://reset#Intent;scheme=pm169;package=${ANDROID_PACKAGE};S.browser_fallback_url=https%3A%2F%2Fpm.example.com%2F;end`);
assert.equal(backToAppUrl(android, true, "https://pm.example.com/"), null, "not inside the app");
assert.equal(backToAppUrl("Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X)", false, "x"), null);
assert.equal(backToAppUrl("Mozilla/5.0 (Windows NT 10.0; Win64; x64)", false, "x"), null);
const manifest = readFileSync("android/app/src/main/AndroidManifest.xml", "utf8");
const main = manifest.slice(manifest.indexOf('android:name=".MainActivity"'), manifest.indexOf('android:name=".AutofillUnlockActivity"'));
assert.ok(main.includes(`android:scheme="${APP_SCHEME}" android:host="reset"`) && main.includes("android.intent.category.BROWSABLE"), "the app answers that address");
assert.ok(readFileSync("android/app/build.gradle", "utf8").includes(`applicationId "${ANDROID_PACKAGE}"`));
console.log("v1268app: passed");
