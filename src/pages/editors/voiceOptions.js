// Firmware tables keep global and lighting keys in different sections across models.
export function configValue(config, key) {
  for (const section of Object.values(config || {})) {
    if (section && Object.hasOwn(section, key)) return section[key]
  }
}

export function optionList(codes, names) {
  return (Array.isArray(codes) ? codes : []).map((code, index) => ({
    code: Number(code), title: names(Number(code), index) ?? `选项 ${code}`,
  })).filter(option => Number.isFinite(option.code))
}

export const noteNames = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B']
export const noteName = number => `${noteNames[number % 12]}${Math.floor(number / 12) - 1}`
export const signed = number => number > 0 ? `+${number}` : String(number)
