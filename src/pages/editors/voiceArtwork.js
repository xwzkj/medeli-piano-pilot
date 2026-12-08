// The APK looks up voice_<stem> in mipmap using the English name from APP_VOICE_TB.
export function voiceArtworkStem(voice, aliases) {
  const name = voice?.name_en?.trim();
  if (!name) return undefined;
  // Match Java's default regex whitespace and replace each separator individually.
  const stem = name.toLowerCase().replace(/[.\-+ \t\n\v\f\r&]/g, '_');
  return Object.hasOwn(aliases, stem) ? aliases[stem] : stem;
}
