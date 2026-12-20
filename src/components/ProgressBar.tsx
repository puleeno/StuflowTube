import React from 'react';
import {AbsoluteFill, useCurrentFrame, useVideoConfig, interpolate} from 'remotion';
import {useTheme} from '../theme';

/** Thanh tiến độ mảnh ở mép dưới video. */
export const ProgressBar: React.FC = () => {
  const frame = useCurrentFrame();
  const {durationInFrames} = useVideoConfig();
  const colors = useTheme();

  const width = interpolate(frame, [0, durationInFrames - 1], [0, 100], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });

  return (
    <AbsoluteFill style={{pointerEvents: 'none'}}>
      <div
        style={{
          position: 'absolute',
          bottom: 0,
          left: 0,
          height: 6,
          width: `${width}%`,
          background: `linear-gradient(90deg, ${colors.gold}, ${colors.goldSoft})`,
        }}
      />
    </AbsoluteFill>
  );
};
