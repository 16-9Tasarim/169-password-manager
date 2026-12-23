// Builds the Safari extension app from extensions/safari. Needs Xcode.
//   node scripts/build-safari.mjs            → local test build (runs on this Mac only)
//   TEAM_ID=XXXXXXXXXX node scripts/build-safari.mjs → signed with the user's Apple Developer team
// Result: desktop/dist-native/safari/169 Safari.app
import { cpSync, existsSync, readdirSync, readFileSync, rmSync, mkdirSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import os from "node:os";
import path from "node:path";

if (process.platform !== "darwin") throw new Error("The Safari extension can only be built on macOS.");
const NAME = "169 Safari";
const BUNDLE = "com.onaltiyadokuz.passwordmanager.safari";
const root = process.cwd();
const out = path.join(root, "desktop", "dist-native", "safari");
const work = path.join(os.tmpdir(), "pm169-safari-build");
const version = JSON.parse(readFileSync("package.json", "utf8")).version;
rmSync(work, { recursive: true, force: true });
mkdirSync(work, { recursive: true });

execFileSync("xcrun", ["safari-web-extension-packager", path.join(root, "extensions", "safari"), "--project-location", work,
  "--app-name", NAME, "--bundle-identifier", BUNDLE, "--macos-only", "--copy-resources", "--no-open", "--no-prompt", "--force"], { stdio: "inherit" });

const project = path.join(work, NAME);
const extDir = path.join(project, `${NAME} Extension`);
// The connection code goes into the one source file that is already part of the project.
const imports = (text) => text.replace(/^import .*$/gm, "");
const rpc = readFileSync("desktop/mac/PM169Rpc.swift", "utf8");
const handler = readFileSync("desktop/mac/safari/SafariWebExtensionHandler.swift", "utf8");
writeFileSync(path.join(extDir, "SafariWebExtensionHandler.swift"),
  `import CryptoKit\nimport Foundation\nimport SafariServices\n${imports(rpc)}\n${imports(handler)}`);
const entitlements = path.join(work, "Extension.entitlements");
cpSync("desktop/mac/safari/Extension.entitlements", entitlements);

// The converter names the app's id differently from its extension's; Xcode then refuses to build.
const xcodeproj = path.join(project, `${NAME}.xcodeproj`);
const projectFile = ["project.xcproj", "project.pbxproj"].map((f) => path.join(xcodeproj, f)).find(existsSync);
const before = readFileSync(projectFile, "utf8");
const after = before.replace(/com\.onaltiyadokuz\.passwordmanager\.(?!safari\b)[A-Za-z0-9-]+/g, BUNDLE);
writeFileSync(projectFile, after);

const team = process.env.TEAM_ID || "";
const derived = path.join(work, "build");
execFileSync("xcodebuild", ["-quiet", "-project", xcodeproj, "-scheme", NAME, "-configuration", "Release", "-derivedDataPath", derived,
  "ARCHS=arm64", "MACOSX_DEPLOYMENT_TARGET=13.0", `MARKETING_VERSION=${version}`,
  ...(team ? [`DEVELOPMENT_TEAM=${team}`, "-allowProvisioningUpdates"] : ["CODE_SIGN_IDENTITY=-", "CODE_SIGN_STYLE=Manual", "DEVELOPMENT_TEAM="]),
  "build"], { stdio: "inherit" });

const app = path.join(derived, "Build", "Products", "Release", `${NAME}.app`);
const plugIns = path.join(app, "Contents", "PlugIns");
const appex = path.join(plugIns, readdirSync(plugIns).find((f) => f.endsWith(".appex")));
// Local network requests to the desktop app, and read access to its connection file only.
execFileSync("plutil", ["-replace", "NSAppTransportSecurity", "-json", '{"NSAllowsLocalNetworking":true}', path.join(appex, "Contents", "Info.plist")]);
const identity = team ? "Developer ID Application" : "-";
const sign = (target, extra) => execFileSync("codesign", ["--force", "--options", "runtime", ...(team ? ["--timestamp"] : []), "--sign", identity, ...extra, target], { stdio: "inherit" });
sign(appex, ["--entitlements", entitlements]);
// v1.2.36: explicit sandbox-only entitlements; --preserve-metadata kept get-task-allow and Apple rejected it.
sign(app, ["--entitlements", "desktop/mac/safari/App.entitlements"]);
execFileSync("codesign", ["--verify", "--deep", "--strict", app], { stdio: "inherit" });
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
execFileSync("ditto", [app, path.join(out, `${NAME}.app`)]);
console.log(`safari extension ready: ${path.join(out, `${NAME}.app`)}`);
