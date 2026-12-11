// Gallery links (https://<host>/g/<slug>) open in the Pixora Gallery phone app
// when it is installed, and in the browser when it is not. Apple and Google
// check two small files on this server before they allow that. Both stay off
// (404) until the keys from the developer accounts are set:
//   APPLE_TEAM_ID            Apple Developer team id, e.g. ABCDE12345
//   PIXORA_GALLERY_IOS_ID    iOS bundle id (default com.pixora.gallery)
//   ANDROID_CERT_SHA256      Play app signing SHA-256, comma separated if several
//   PIXORA_GALLERY_ANDROID_ID Android package (default com.pixora.gallery)

type Env = Record<string, string | undefined>;

const TEAM = /^[A-Z0-9]{10}$/;
const BUNDLE = /^[A-Za-z0-9.-]{3,155}$/;
const SHA = /^([0-9A-F]{2}:){31}[0-9A-F]{2}$/;

export function appleAppSiteAssociation(env: Env = process.env) {
  const team = (env.APPLE_TEAM_ID || "").trim().toUpperCase();
  const bundle = (env.PIXORA_GALLERY_IOS_ID || "com.pixora.gallery").trim();
  if (!TEAM.test(team) || !BUNDLE.test(bundle)) return null;
  return {
    applinks: {
      details: [{ appIDs: [`${team}.${bundle}`], components: [{ "/": "/g/*", comment: "Client galleries" }] }],
    },
  };
}

export function androidAssetLinks(env: Env = process.env) {
  const pkg = (env.PIXORA_GALLERY_ANDROID_ID || "com.pixora.gallery").trim();
  const prints = (env.ANDROID_CERT_SHA256 || "")
    .split(",")
    .map((s) => s.trim().toUpperCase())
    .filter((s) => SHA.test(s));
  if (!prints.length || !BUNDLE.test(pkg)) return null;
  return [
    {
      relation: ["delegate_permission/common.handle_all_urls"],
      target: { namespace: "android_app", package_name: pkg, sha256_cert_fingerprints: prints },
    },
  ];
}
