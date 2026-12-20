import React from 'react';
import {AbsoluteFill, interpolate, spring, useCurrentFrame, useVideoConfig} from 'remotion';
import type {StorySceneData} from '../types';
import {Background} from '../components/Background';
import {BrandBug} from '../components/BrandBug';
import {Captions} from '../components/Captions';
import {fonts, useTheme} from '../theme';
import {useLayout} from '../layout';

type Props = {
  scene: StorySceneData;
  channel: string;
  brandTag: string;
  durationInFrames: number;
};

/** Cảnh kể chuyện: media toàn màn hình, phụ đề kể mạch truyện, không có tiêu đề lớn. */
export const StoryScene: React.FC<Props> = ({scene, channel, brandTag, durationInFrames}) => {
  const frame = useCurrentFrame();
  const {fps} = useVideoConfig();
  const {s, fs, isPortrait} = useLayout();
  const colors = useTheme();

  const enter = spring({frame: frame - 8, fps, config: {damping: 200, stiffness: 110}});

  return (
    <AbsoluteFill>
      <Background
        image={scene.image}
        video={scene.video}
        durationInFrames={durationInFrames}
        dim={0.48}
        zoom={1.09}
        panX={1.2}
      />

      <BrandBug channel={channel} tag={brandTag} />

      {scene.kicker ? (
        <div
          style={{
            position: 'absolute',
            left: isPortrait ? 70 : 110 * s,
            right: isPortrait ? 70 : 110 * s,
            top: isPortrait ? 300 : 190 * s,
            opacity: enter,
            transform: `translateY(${interpolate(enter, [0, 1], [18, 0])}px)`,
          }}
        >
          <div style={{width: 54 * s, height: 3 * s, background: colors.gold, marginBottom: 16 * s}} />
          <span
            style={{
              fontFamily: fonts.headingItalic,
              fontStyle: 'italic',
              fontWeight: 500,
              fontSize: 44 * fs,
              color: colors.cream,
              textShadow: '0 4px 20px rgba(0,0,0,0.6)',
            }}
          >
            {scene.kicker}
          </span>
        </div>
      ) : null}

      <Captions
        lines={scene.captions}
        durationInFrames={durationInFrames}
        delay={12}
        align="center"
        bottom={130}
      />
    </AbsoluteFill>
  );
};
