import React from 'react';
import {
  AbsoluteFill,
  Img,
  OffthreadVideo,
  interpolate,
  staticFile,
  useCurrentFrame,
} from 'remotion';
import {hexToRgb, useTheme} from '../theme';

type Props = {
  image?: string;
  video?: string;
  durationInFrames: number;
  /** Lớp phủ tối để chữ dễ đọc. 0..1 */
  dim?: number;
  /** Hiệu ứng phóng chậm (Ken Burns). */
  zoom?: number;
  /** Chuyển động ngang nhẹ, theo phần trăm chiều rộng. */
  panX?: number;
};

export const Background: React.FC<Props> = ({
  image,
  video,
  durationInFrames,
  dim = 0.55,
  zoom = 1.08,
  panX = 0,
}) => {
  const frame = useCurrentFrame();
  const colors = useTheme();
  const inkRgb = hexToRgb(colors.ink);

  const progress = interpolate(frame, [0, Math.max(1, durationInFrames)], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });

  const scale = interpolate(progress, [0, 1], [1, zoom]);
  const translateX = interpolate(progress, [0, 1], [0, panX]);
  const mediaStyle: React.CSSProperties = {
    width: '100%',
    height: '100%',
    objectFit: 'cover',
    transform: `scale(${scale}) translateX(${translateX}%)`,
  };

  return (
    <AbsoluteFill style={{backgroundColor: colors.ink, overflow: 'hidden'}}>
      {video ? (
        <OffthreadVideo src={staticFile(video)} muted style={mediaStyle} />
      ) : image ? (
        <Img src={staticFile(image)} style={mediaStyle} />
      ) : null}

      {/* Lớp phủ tối, có sắc nâu ấm */}
      <AbsoluteFill
        style={{
          background: `linear-gradient(180deg, rgba(${inkRgb},${Math.min(1, dim + 0.15)}) 0%, rgba(${inkRgb},${dim}) 45%, rgba(${inkRgb},${Math.min(1, dim + 0.3)}) 100%)`,
        }}
      />

      {/* Viền tối bốn góc (vignette) */}
      <AbsoluteFill
        style={{
          background:
            'radial-gradient(ellipse at center, rgba(0,0,0,0) 45%, rgba(0,0,0,0.55) 100%)',
        }}
      />
    </AbsoluteFill>
  );
};
