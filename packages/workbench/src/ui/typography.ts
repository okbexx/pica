// 引擎以整数保存字号档位。界面和偏好编辑器共用同一组像素换算。
export const fonts = {
  fontSizeInterface: { step: 0.5, offset: 4.5 },
  fontSizePrompt: { step: 1, offset: -0.5 },
  fontSizeCode: { step: 1, offset: -1 },
  fontSizeTerminal: { step: 1, offset: 0 },
};
export function fontSize(name: keyof typeof fonts, value: number) {
  const { step, offset } = fonts[name];
  const px = value * step + offset;
  return name === 'fontSizeInterface' ? Math.min(px, 13) : px;
}
