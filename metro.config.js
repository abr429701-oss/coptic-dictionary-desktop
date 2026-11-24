const path = require("path");
const { getDefaultConfig } = require("expo/metro-config");
const config = getDefaultConfig(__dirname);
config.resolver.assetExts.push("db", "wasm", "sql");
config.resolver.sourceExts.push("wasm");
// Desktop: use the Electron-backed file system instead of expo-file-system.
const prev = config.resolver.resolveRequest;
config.resolver.resolveRequest = (ctx, name, platform) => {
  if (name === "expo-file-system/legacy" || name === "expo-file-system") {
    return { type: "sourceFile", filePath: path.join(__dirname, "utils", "desktopFS.ts") };
  }
  return (prev || ctx.resolveRequest)(ctx, name, platform);
};
module.exports = config;
