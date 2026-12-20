import React from 'react';
import {AbsoluteFill, interpolate, spring, useCurrentFrame, useVideoConfig} from 'remotion';
import type {QuoteSceneData} from '../types';
import {Background} from '../components/Background';
import {fonts, useTheme} from '../theme';
import {useLayout} from '../layout';

type Props = {
  scene: QuoteSceneData;
  durationInFrames: number;
};

export const QuoteScene: React.FC<Props> = ({scene, durationInFrames}) => {
  const frame = useCurrentFrame();
  const {fps} = useVideoConfig();
  const {s, fs, isPortrait} = useLayout();
  const colors = useTheme();

  const enter = spring({frame: frame - 10, fps, config: {damping: 200, stiffness: 100}});
  const authorOpacity = interpolate(frame, [45, 65], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });

  return (
    <AbsoluteFill style={{alignItems: 'center', justifyContent: 'center'}}>
      <Background
        image={scene.image}
        video={scene.video}
        durationInFrames={durationInFrames}
        dim={0.66}
        zoom={1.08}
        panX={-1.2}
      />
      <AbsoluteFill
        style={{
          background:
            'radial-gradient(ellipse at center, rgba(20,17,13,0.35) 0%, rgba(20,17,13,0.75) 100%)',
        }}
      />

      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          textAlign: 'center',
          maxWidth: isPortrait ? undefined : 1400 * s,
          padding: isPortrait ? '0 70px' : `0 ${100 * s}px`,
          opacity: enter,
          transform: `scale(${interpolate(enter, [0, 1], [0.96, 1])})`,
        }}
      >
        <div
          style={{
            fontFamily: fonts.heading,
            fontSize: 140 * fs,
            lineHeight: 0.6,
            color: colors.gold,
            marginBottom: 40 * s,
          }}
        >
          &ldquo;
        </div>

        <p
          style={{
            margin: 0,
            fontFamily: fonts.headingItalic,
            fontStyle: 'italic',
            fontWeight: 500,
            fontSize: 68 * fs,
            lineHeight: 1.3,
            color: colors.cream,
            textShadow: '0 4px 26px rgba(0,0,0,0.6)',
          }}
        >
          {scene.text}
        </p>

        <div
          style={{
            margin: `${46 * s}px 0 ${26 * s}px`,
            width: 90 * s,
            height: 3 * s,
            background: colors.gold,
          }}
        />

        <span
          style={{
            fontFamily: fonts.body,
            fontWeight: 600,
            fontSize: 26 * fs,
            letterSpacing: '0.2em',
            textTransform: 'uppercase',
            color: colors.goldSoft,
            opacity: authorOpacity,
          }}
        >
          {scene.author}
        </span>
      </div>
    </AbsoluteFill>
  );
};
