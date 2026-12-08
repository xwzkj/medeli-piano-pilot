// The standalone edition embeds the same files used by the hosted site.
export function assetUrl(path) {
  return (
    window.PianoPilotAssets?.[path] ?? `${import.meta.env.BASE_URL}${path}`
  );
}
