// GLE-211: Preferences/Watermark write the account's collection defaults into
// the default preset (User.galleryDefaultPresetId), which new collections
// already inherit. When none is set yet, create "Gallery Defaults" and make
// it the default.
export async function ensureDefaultPreset(currentId: string): Promise<string> {
  if (currentId) return currentId;
  const res = await fetch("/api/presets", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name: "Gallery Defaults", settings: {} }),
  });
  if (!res.ok) return "";
  const { id } = (await res.json()) as { id: string };
  const r = await fetch("/api/account", {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ galleryDefaultPresetId: id }),
  });
  return r.ok ? id : "";
}
