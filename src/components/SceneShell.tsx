import React from 'react';
import {AbsoluteFill, interpolate, useCurrentFrame, useVideoConfig} from 'remotion';

type Props = {
  durationInFrames: number;
  children: React.ReactNode;
};

/** Bọc mỗi cảnh: mờ dần vào đầu cảnh, mờ dần ra cuối cảnh, kèm chuyển động chiều sâu nhẹ. */
export const SceneShell: React.FC<Props> = ({durationInFrames, children}) => {
  const frame = useCurrentFrame();
  const {fps} = useVideoConfig();
  const fadeIn = Math.round(fps * 0.4);
  const fadeOut = Math.round(fps * 0.35);

  const opacity = interpolate(
    frame,
    [0, fadeIn, Math.max(fadeIn + 1, durationInFrames - fadeOut), durationInFrames],
    [0, 1, 1, 0],
    {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'},
  );

  const scale = interpolate(frame, [0, fadeIn], [1.035, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });

  return (
    <AbsoluteFill style={{opacity, transform: `scale(${scale})`}}>{children}</AbsoluteFill>
  );
};
