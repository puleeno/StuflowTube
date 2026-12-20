import React from 'react';
import {AbsoluteFill, interpolate, spring, useCurrentFrame, useVideoConfig} from 'remotion';
import type {HookSceneData} from '../types';
import {Background} from '../components/Background';
import {BrandBug} from '../components/BrandBug';
import {fonts, useTheme} from '../theme';
import {useLayout} from '../layout';

type Props = {
  scene: HookSceneData;
  channel: string;
  brandTag: string;
  durationInFrames: number;
};

export const HookScene: React.FC<Props> = ({scene, channel, brandTag, durationInFrames}) => {
  const frame = useCurrentFrame();
  const {fps} = useVideoConfig();
  const {s, fs, isPortrait} = useLayout();
  const colors = useTheme();
  const words = scene.title.split(/\s+/).filter(Boolean);

  const labelOpacity = interpolate(frame, [15, 32], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });
  const subOpacity = interpolate(frame, [55, 75], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });
  const lineWidth = interpolate(frame, [30, 60], [0, 220 * s], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });

  return (
    <AbsoluteFill>
      <Background
        image={scene.image}
        video={scene.video}
        durationInFrames={durationInFrames}
        dim={0.5}
        zoom={1.1}
        panX={-1.5}
      />
      <BrandBug channel={channel} tag={brandTag} />

      <div
        style={{
          position: 'absolute',
          left: isPortrait ? 70 : 110 * s,
          right: isPortrait ? 70 : 110 * s,
          bottom: isPortrait ? 430 : 190 * s,
          maxWidth: isPortrait ? undefined : 1480 * s,
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 22 * s,
            opacity: labelOpacity,
            marginBottom: 28 * s,
          }}
        >
          <span
            style={{
              fontFamily: fonts.body,
              fontWeight: 700,
              fontSize: 24 * fs,
              letterSpacing: '0.24em',
              textTransform: 'uppercase',
              color: colors.ink,
              background: colors.gold,
              padding: `${10 * fs}px ${22 * fs}px`,
              borderRadius: 999,
            }}
          >
            {scene.episodeLabel}
          </span>
          <div style={{height: 3 * s, width: lineWidth, background: colors.goldSoft}} />
        </div>

        <h1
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
          {words.map((word, i) => {
            const appear = spring({
              frame: frame - 18 - i * 4,
              fps,
              config: {damping: 200, stiffness: 120},
            });
            return (
              <span
                key={i}
                style={{
                  display: 'inline-block',
                  marginRight: '0.26em',
                  opacity: appear,
                  transform: `translateY(${interpolate(appear, [0, 1], [40, 0])}px)`,
                }}
              >
                {word}
              </span>
            );
          })}
        </h1>

        <p
          style={{
            margin: `${30 * s}px 0 0`,
            fontFamily: fonts.body,
            fontSize: 34 * fs,
            fontWeight: 500,
            color: colors.goldSoft,
            opacity: subOpacity,
            letterSpacing: '0.02em',
          }}
        >
          {scene.subtitle}
        </p>
      </div>
    </AbsoluteFill>
  );
};
