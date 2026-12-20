import {loadFont as loadPlayfair} from '@remotion/google-fonts/PlayfairDisplay';
import {loadFont as loadBeVietnam} from '@remotion/google-fonts/BeVietnamPro';

export const colors = {
  cream: '#F7EDD9',
  gold: '#E0A94A',
  goldSoft: '#F2C879',
  river: '#1E3A2F',
  ink: '#14110D',
  brown: '#5A3A1E',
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
