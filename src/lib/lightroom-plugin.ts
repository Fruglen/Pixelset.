import { readFile } from "fs/promises";
import path from "path";
import JSZip from "jszip";

// D01: the Lightroom Classic publish plugin, zipped on request with this Pixora's address filled in.

export const PLUGIN_DIR = path.join(process.cwd(), "integrations", "lightroom", "Pixora.lrplugin");
export const PLUGIN_FILES = ["Info.lua", "PixoraPublishServiceProvider.lua", "PixoraAPI.lua", "PixoraJSON.lua", "PixoraConfig.lua"] as const;

/** Only a plain https (or local http) address goes into the Lua file. */
export function pluginServerUrl(raw: string): string {
  const url = (raw || "").trim().replace(/\/+$/, "");
  return /^https?:\/\/[A-Za-z0-9.-]+(:\d+)?(\/[A-Za-z0-9._~-]+)*$/.test(url) ? url : "";
}

export function pluginConfig(serverUrl: string): string {
  return `-- Filled in by Pixora when you downloaded the plugin; you can change it in the publish settings.\nreturn { serverUrl = "${pluginServerUrl(serverUrl)}" }\n`;
}

export async function buildLightroomPlugin(serverUrl: string): Promise<Buffer> {
  const zip = new JSZip();
  const folder = zip.folder("Pixora.lrplugin")!;
  for (const name of PLUGIN_FILES) {
    if (name === "PixoraConfig.lua") folder.file(name, pluginConfig(serverUrl));
    else folder.file(name, await readFile(path.join(PLUGIN_DIR, name), "utf8"));
  }
  zip.file(
    "How to install.txt",
    [
      "Pixora publish service for Lightroom Classic",
      "",
      "1. Unzip this file and keep the Pixora.lrplugin folder somewhere it will stay (for example Documents).",
      "2. In Lightroom Classic choose File > Plug-in Manager, click Add and pick the Pixora.lrplugin folder.",
      "3. In Pixora open Client Gallery > Tools > Upload API and create a token.",
      "4. In Lightroom's Publish Services panel click Set Up next to Pixora, paste the token and click Test connection.",
      "5. Make a collection set for each gallery and collections inside it for its sets. Drag photos in and click Publish.",
      "",
      "Edited photos show under Modified Photos to Re-Publish; publishing them again replaces the picture and keeps its favorites and comments.",
      "Removing a photo from a published collection moves it to Pixora's Trash for 30 days.",
      "",
    ].join("\r\n"),
  );
  return zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" });
}
