import React from 'react';
import {AbsoluteFill, interpolate, spring, useCurrentFrame, useVideoConfig} from 'remotion';
import type {DishSceneData} from '../types';
import {Background} from '../components/Background';
import {BrandBug} from '../components/BrandBug';
import {Captions} from '../components/Captions';
import {fonts, useTheme} from '../theme';
import {useLayout} from '../layout';

type Props = {
  scene: DishSceneData;
  channel: string;
  brandTag: string;
  durationInFrames: number;
};

export const DishScene: React.FC<Props> = ({scene, channel, brandTag, durationInFrames}) => {
  const frame = useCurrentFrame();
  const {fps} = useVideoConfig();
  const {s, fs, isPortrait, width} = useLayout();
  const colors = useTheme();

  const enter = spring({frame: frame - 8, fps, config: {damping: 200, stiffness: 110}});

  return (
    <AbsoluteFill>
      <Background
        image={scene.image}
        video={scene.video}
        durationInFrames={durationInFrames}
        dim={0.42}
        zoom={1.1}
        panX={1.5}
      />

      {isPortrait ? (
        <AbsoluteFill
          style={{
            background:
              'linear-gradient(180deg, rgba(20,17,13,0.8) 0%, rgba(20,17,13,0.35) 40%, rgba(20,17,13,0.1) 60%, rgba(20,17,13,0.75) 100%)',
          }}
        />
      ) : (
        <AbsoluteFill
          style={{
            background:
              'linear-gradient(90deg, rgba(20,17,13,0.88) 0%, rgba(20,17,13,0.55) 42%, rgba(20,17,13,0) 72%)',
          }}
        />
      )}

      <BrandBug channel={channel} tag={brandTag} />

      <div
        style={{
          position: 'absolute',
          left: isPortrait ? 70 : 110 * s,
          top: isPortrait ? 430 : 200 * s,
          maxWidth: isPortrait ? width - 140 : 1050 * s,
          opacity: enter,
          transform: `translateX(${interpolate(enter, [0, 1], [-30, 0])}px)`,
        }}
      >
        <div style={{display: 'flex', alignItems: 'center', gap: 16 * s, marginBottom: 22 * s}}>
          <div style={{width: 54 * s, height: 3 * s, background: colors.gold}} />
          <span
            style={{
              fontFamily: fonts.body,
              fontWeight: 700,
              fontSize: 26 * fs,
              letterSpacing: '0.18em',
              textTransform: 'uppercase',
              color: colors.goldSoft,
            }}
          >
            {scene.kicker}
          </span>
        </div>

        <h2
          style={{
            margin: 0,
            fontFamily: fonts.heading,
            fontWeight: 900,
            fontSize: 104 * fs,
            lineHeight: 1.08,
            color: colors.cream,
            textShadow: '0 6px 30px rgba(0,0,0,0.55)',
          }}
        >
          {scene.title}
        </h2>
      </div>

      <Captions lines={scene.captions} durationInFrames={durationInFrames} delay={14} align="left" bottom={120} />
    </AbsoluteFill>
  );
};
