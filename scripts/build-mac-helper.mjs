// Builds the Mac helper (browser connection, typing, clipboard). Needs the Xcode command line tools.
import { mkdirSync } from "node:fs";
import { execFileSync } from "node:child_process";

if (process.platform !== "darwin") throw new Error("The Mac helper can only be built on macOS.");
mkdirSync("desktop/dist-native", { recursive: true });
execFileSync("xcrun", ["swiftc", "-O", "-target", "arm64-apple-macos12.0", "-o", "desktop/dist-native/pm169-mac-helper",
  "desktop/mac/PM169Rpc.swift", "desktop/mac/main.swift"], { stdio: "inherit" });
console.log("mac helper ready");
