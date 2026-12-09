// Detect API availability without opening a chooser or requesting permissions.
export function connectionCapabilities({ navigator: nav = globalThis.navigator, host = globalThis.window, android = null } = {}) {
  const capability = (supported, message = '') => ({ supported, message });
  if (android) return {
    bluetooth: capability(true),
    midi: capability(!!android.hasUsb, android.hasUsb ? '' : '当前应用版本不支持 USB MIDI，请更新应用。'),
  };
  const policy = host?.document?.permissionsPolicy ?? host?.document?.featurePolicy;
  function check(feature, available, label) {
    if (host?.isSecureContext === false) return capability(false, '当前页面不是安全环境，请通过 HTTPS 或 localhost 打开后连接。');
    if (!available) return capability(false, `当前浏览器不支持 ${label}，请查看下方疑难解答。`);
    if (policy?.allowsFeature && !policy.allowsFeature(feature)) return capability(false, `当前页面的权限策略禁止 ${label}，请在独立页面打开或联系网站管理员。`);
    return capability(true);
  }
  return {
    bluetooth: check('bluetooth', typeof nav?.bluetooth?.requestDevice === 'function', 'Web Bluetooth'),
    midi: check('midi', typeof nav?.requestMIDIAccess === 'function', 'Web MIDI'),
  };
}
