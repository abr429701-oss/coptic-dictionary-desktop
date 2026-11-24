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
  if (name === "expo-sharing") {
    return { type: "sourceFile", filePath: path.join(__dirname, "utils", "desktopSharing.ts") };
  }
  if (name === "expo-print") return { type: "sourceFile", filePath: path.join(__dirname, "utils", "desktopPrint.ts") };
  if (name === "react-native-view-shot") return { type: "sourceFile", filePath: path.join(__dirname, "utils", "desktopViewShot.ts") };
  if (name === "expo-media-library") return { type: "sourceFile", filePath: path.join(__dirname, "utils", "desktopMedia.ts") };
  return (prev || ctx.resolveRequest)(ctx, name, platform);
};
module.exports = config;
