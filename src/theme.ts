import {createContext, useContext} from 'react';
import {loadFont as loadPlayfair} from '@remotion/google-fonts/PlayfairDisplay';
import {loadFont as loadBeVietnam} from '@remotion/google-fonts/BeVietnamPro';
import {getStylePreset} from './styles';

export const colors = getStylePreset().colors;

/** Bộ màu của phong cách đang chọn trong tập video. */
export const paletteFor = (style?: string) => getStylePreset(style).colors;

export const ThemeContext = createContext(colors);

export const useTheme = () => useContext(ThemeContext);

/** Đổi mã màu hex sang chuỗi "r,g,b" để dùng trong rgba(). */
export const hexToRgb = (hex: string) => {
  const clean = hex.replace('#', '');
  const full = clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean;
  const n = parseInt(full, 16);
  return `${(n >> 16) & 255},${(n >> 8) & 255},${n & 255}`;
};

const playfair = loadPlayfair('normal', {
  weights: ['400', '700', '900'],
  subsets: ['latin', 'vietnamese'],
});

const playfairItalic = loadPlayfair('italic', {
  weights: ['500'],
  subsets: ['latin', 'vietnamese'],
});

const beVietnam = loadBeVietnam('normal', {
  weights: ['400', '500', '600', '700'],
  subsets: ['latin', 'vietnamese'],
});

export const fonts = {
  heading: playfair.fontFamily,
  headingItalic: playfairItalic.fontFamily,
  body: beVietnam.fontFamily,
};

export const TABLETOP_WIDTH = 1920;
export const TABLETOP_HEIGHT = 1080;
