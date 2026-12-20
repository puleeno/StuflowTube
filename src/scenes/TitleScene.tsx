import React from 'react';
import {AbsoluteFill, interpolate, spring, useCurrentFrame, useVideoConfig} from 'remotion';
import type {TitleSceneData} from '../types';
import {Background} from '../components/Background';
import {fonts, useTheme} from '../theme';
import {useLayout} from '../layout';

type Props = {
  scene: TitleSceneData;
  durationInFrames: number;
};

export const TitleScene: React.FC<Props> = ({scene, durationInFrames}) => {
  const frame = useCurrentFrame();
  const {fps} = useVideoConfig();
  const {s, fs, isPortrait} = useLayout();
  const colors = useTheme();

  const enter = spring({frame: frame - 10, fps, config: {damping: 200, stiffness: 110}});
  const lineWidth = interpolate(frame, [15, 50], [0, 360 * s], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });
  const subOpacity = interpolate(frame, [40, 60], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });

  return (
    <AbsoluteFill style={{alignItems: 'center', justifyContent: 'center'}}>
      <Background
        image={scene.image}
        video={scene.video}
        durationInFrames={durationInFrames}
        dim={0.62}
        zoom={1.14}
        panX={1.5}
      />

      <div
        style={{
          position: 'relative',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          textAlign: 'center',
          padding: isPortrait ? '0 70px' : `0 ${120 * s}px`,
          opacity: enter,
          transform: `translateY(${interpolate(enter, [0, 1], [30, 0])}px)`,
        }}
      >
        <span
          style={{
            fontFamily: fonts.body,
            fontWeight: 600,
            fontSize: 26 * fs,
            letterSpacing: '0.34em',
            textTransform: 'uppercase',
            color: colors.goldSoft,
          }}
        >
          {scene.episodeLabel}
        </span>

        <div
          style={{
            margin: `${34 * s}px 0 ${22 * s}px`,
            width: lineWidth,
            height: 3 * s,
            background: `linear-gradient(90deg, rgba(224,169,74,0), ${colors.gold}, rgba(224,169,74,0))`,
          }}
        />

        <h1
          style={{
            margin: 0,
            fontFamily: fonts.heading,
            fontWeight: 900,
            fontSize: 150 * fs,
            lineHeight: 1.05,
            color: colors.cream,
            textShadow: '0 8px 40px rgba(0,0,0,0.6)',
          }}
        >
          {scene.title}
        </h1>

        <p
          style={{
            margin: `${40 * s}px 0 0`,
            fontFamily: fonts.headingItalic,
            fontStyle: 'italic',
            fontSize: 46 * fs,
            color: colors.cream,
            opacity: subOpacity,
          }}
        >
          {scene.subtitle}
        </p>
      </div>
    </AbsoluteFill>
  );
};
