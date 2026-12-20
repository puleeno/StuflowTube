import React from 'react';
import {AbsoluteFill, interpolate, spring, useCurrentFrame, useVideoConfig} from 'remotion';
import type {OutroSceneData} from '../types';
import {Background} from '../components/Background';
import {fonts, useTheme} from '../theme';
import {useLayout} from '../layout';

type Props = {
  scene: OutroSceneData;
  channel: string;
  brandTag: string;
  durationInFrames: number;
};

export const OutroScene: React.FC<Props> = ({scene, channel, brandTag, durationInFrames}) => {
  const frame = useCurrentFrame();
  const {fps} = useVideoConfig();
  const {s, fs, isPortrait} = useLayout();
  const colors = useTheme();

  const enter = spring({frame: frame - 8, fps, config: {damping: 200, stiffness: 110}});
  const button = spring({frame: frame - 38, fps, config: {damping: 14, stiffness: 160}});
  const pulse = 1 + Math.sin(Math.max(0, frame - 50) / 7) * 0.025 * (frame > 50 ? 1 : 0);

  return (
    <AbsoluteFill style={{alignItems: 'center', justifyContent: 'center'}}>
      <Background
        image={scene.image}
        video={scene.video}
        durationInFrames={durationInFrames}
        dim={0.68}
        zoom={1.08}
      />

      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          textAlign: 'center',
          padding: isPortrait ? '0 70px' : `0 ${120 * s}px`,
          opacity: enter,
          transform: `translateY(${interpolate(enter, [0, 1], [26, 0])}px)`,
        }}
      >
        <span
          style={{
            fontFamily: fonts.body,
            fontWeight: 700,
            fontSize: 24 * fs,
            letterSpacing: '0.3em',
            textTransform: 'uppercase',
            color: colors.goldSoft,
          }}
        >
          {brandTag}
        </span>

        <h2
          style={{
            margin: `${26 * s}px 0 0`,
            fontFamily: fonts.heading,
            fontWeight: 900,
            fontSize: 96 * fs,
            lineHeight: 1.1,
            color: colors.cream,
            textShadow: '0 6px 30px rgba(0,0,0,0.55)',
          }}
        >
          {scene.title}
        </h2>

        <p
          style={{
            margin: `${30 * s}px 0 0`,
            maxWidth: isPortrait ? undefined : 980 * s,
            fontFamily: fonts.body,
            fontSize: 34 * fs,
            lineHeight: 1.5,
            fontWeight: 500,
            color: colors.cream,
          }}
        >
          {scene.message}
        </p>

        <div
          style={{
            marginTop: 56 * s,
            display: 'flex',
            flexDirection: isPortrait ? 'column' : 'row',
            alignItems: 'center',
            gap: isPortrait ? 20 : 28 * s,
            transform: `scale(${interpolate(button, [0, 1], [0.6, 1]) * pulse})`,
            opacity: button,
          }}
        >
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 16 * s,
              padding: `${22 * fs}px ${48 * fs}px`,
              borderRadius: 999,
              background: colors.gold,
              color: colors.ink,
              fontFamily: fonts.body,
              fontWeight: 700,
              fontSize: 32 * fs,
              letterSpacing: '0.04em',
            }}
          >
            <svg width={34 * fs} height={34 * fs} viewBox="0 0 24 24" fill={colors.ink}>
              <path d="M21.6 7.2a2.8 2.8 0 0 0-2-2C17.8 4.7 12 4.7 12 4.7s-5.8 0-7.6.5a2.8 2.8 0 0 0-2 2A29 29 0 0 0 2 12a29 29 0 0 0 .4 4.8 2.8 2.8 0 0 0 2 2c1.8.5 7.6.5 7.6.5s5.8 0 7.6-.5a2.8 2.8 0 0 0 2-2A29 29 0 0 0 22 12a29 29 0 0 0-.4-4.8zM10 15.2V8.8l5.4 3.2-5.4 3.2z" />
            </svg>
            {scene.buttonLabel}
          </div>
          <span
            style={{
              fontFamily: fonts.body,
              fontSize: 28 * fs,
              fontWeight: 600,
              color: colors.goldSoft,
            }}
          >
            {scene.handle}
          </span>
        </div>

        <span
          style={{
            marginTop: 46 * s,
            fontFamily: fonts.headingItalic,
            fontStyle: 'italic',
            fontSize: 30 * fs,
            color: colors.cream,
            opacity: 0.85,
          }}
        >
          {channel}
        </span>
      </div>
    </AbsoluteFill>
  );
};
