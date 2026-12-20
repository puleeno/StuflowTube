import {useVideoConfig} from 'remotion';

/**
 * Tỉ lệ kích thước dùng cho cả khung ngang (1920x1080) và khung dọc (1080x1920).
 * - s: tỉ lệ cho khoảng cách, vị trí (theo chiều rộng).
 * - fs: tỉ lệ cho cỡ chữ. Khung dọc dùng chữ lớn hơn để dễ đọc trên điện thoại.
 */
export const useLayout = () => {
  const {width, height} = useVideoConfig();
  const isPortrait = height > width;
  const s = width / 1920;
  const fs = s * (isPortrait ? 1.5 : 1);

  return {s, fs, isPortrait, width, height};
};
