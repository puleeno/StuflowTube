export type StyleKey = 'song-nuoc' | 'bep-que' | 'dong-lua' | 'hoang-hon';

export type Palette = {
  cream: string;
  gold: string;
  goldSoft: string;
  river: string;
  ink: string;
  brown: string;
};

export type StylePreset = {
  key: StyleKey;
  name: string;
  description: string;
  colors: Palette;
};

/** Các bộ màu phong cách cho video. Chọn ở tab "Tập video" trong studio. */
export const STYLE_PRESETS: StylePreset[] = [
  {
    key: 'song-nuoc',
    name: 'Sông nước',
    description: 'Vàng lúa · kem · nâu đất (mặc định)',
    colors: {
      cream: '#F7EDD9',
      gold: '#E0A94A',
      goldSoft: '#F2C879',
      river: '#1E3A2F',
      ink: '#14110D',
      brown: '#5A3A1E',
    },
  },
  {
    key: 'bep-que',
    name: 'Bếp quê',
    description: 'Cam đất · kem ấm · nâu than',
    colors: {
      cream: '#FFF1DE',
      gold: '#D96C3B',
      goldSoft: '#F3A56B',
      river: '#3A1E14',
      ink: '#160F0C',
      brown: '#6B3A1E',
    },
  },
  {
    key: 'dong-lua',
    name: 'Đồng lúa',
    description: 'Xanh lúa · kem sáng · xanh sông',
    colors: {
      cream: '#F3F5E4',
      gold: '#8FBF5A',
      goldSoft: '#C9E08A',
      river: '#1E3A2F',
      ink: '#0E1512',
      brown: '#3E4D22',
    },
  },
  {
    key: 'hoang-hon',
    name: 'Hoàng hôn',
    description: 'Hồng tím · kem hồng · tím đêm',
    colors: {
      cream: '#FBF0F5',
      gold: '#E0709A',
      goldSoft: '#F5A8C4',
      river: '#2E2148',
      ink: '#14101C',
      brown: '#5A3A5E',
    },
  },
];

export const getStylePreset = (key?: string): StylePreset =>
  STYLE_PRESETS.find((p) => p.key === key) ?? STYLE_PRESETS[0];
