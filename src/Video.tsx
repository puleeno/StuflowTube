import React from 'react';
import {AbsoluteFill, Audio, staticFile} from 'remotion';
import {TransitionSeries, linearTiming} from '@remotion/transitions';
import {fade} from '@remotion/transitions/fade';
import {slide} from '@remotion/transitions/slide';
import type {Episode, SceneData} from './types';
import {ThemeContext, paletteFor} from './theme';
import {SceneShell} from './components/SceneShell';
import {ProgressBar} from './components/ProgressBar';
import {HookScene} from './scenes/HookScene';
import {TitleScene} from './scenes/TitleScene';
import {StoryScene} from './scenes/StoryScene';
import {DishScene} from './scenes/DishScene';
import {QuoteScene} from './scenes/QuoteScene';
import {OutroScene} from './scenes/OutroScene';

/** Thời gian chuyển cảnh, tính bằng frame (0.5 giây ở 30fps). */
export const TRANSITION_FRAMES = 15;

export const sceneDurationInFrames = (scene: SceneData, fps: number) =>
  Math.max(TRANSITION_FRAMES + 1, Math.round(scene.durationInSeconds * fps));

export const episodeDurationInFrames = (episode: Episode) => {
  const total = episode.scenes.reduce(
    (sum, scene) => sum + sceneDurationInFrames(scene, episode.fps),
    0,
  );
  const overlaps = Math.max(0, episode.scenes.length - 1) * TRANSITION_FRAMES;
  return Math.max(1, total - overlaps);
};

const SceneRenderer: React.FC<{
  scene: SceneData;
  channel: string;
  brandTag: string;
  durationInFrames: number;
}> = ({scene, channel, brandTag, durationInFrames}) => {
  switch (scene.type) {
    case 'hook':
      return (
        <HookScene scene={scene} channel={channel} brandTag={brandTag} durationInFrames={durationInFrames} />
      );
    case 'title':
      return <TitleScene scene={scene} durationInFrames={durationInFrames} />;
    case 'story':
      return (
        <StoryScene scene={scene} channel={channel} brandTag={brandTag} durationInFrames={durationInFrames} />
      );
    case 'dish':
      return (
        <DishScene scene={scene} channel={channel} brandTag={brandTag} durationInFrames={durationInFrames} />
      );
    case 'quote':
      return <QuoteScene scene={scene} durationInFrames={durationInFrames} />;
    case 'outro':
      return (
        <OutroScene scene={scene} channel={channel} brandTag={brandTag} durationInFrames={durationInFrames} />
      );
  }
};

/** Món ăn và cảnh kể chuyện trượt vào từ phải; các cảnh còn lại mờ dần. */
const transitionFor = (scene: SceneData) =>
  scene.type === 'dish' || scene.type === 'story'
    ? slide({direction: 'from-right'})
    : fade();

export const EpisodeVideo: React.FC<{episode: Episode}> = ({episode}) => {
  const timing = linearTiming({durationInFrames: TRANSITION_FRAMES});
  const palette = paletteFor(episode.style);

  return (
    <ThemeContext.Provider value={palette}>
    <AbsoluteFill style={{backgroundColor: palette.ink}}>
      {episode.music ? (
        <Audio src={staticFile(episode.music)} loop volume={0.22} />
      ) : null}

      <TransitionSeries>
        {episode.scenes.flatMap((scene, index) => {
          const duration = sceneDurationInFrames(scene, episode.fps);
          const elements: React.ReactNode[] = [];
          if (index > 0) {
            elements.push(
              <TransitionSeries.Transition
                key={`transition-${index}`}
                presentation={transitionFor(scene)}
                timing={timing}
              />,
            );
          }
          elements.push(
            <TransitionSeries.Sequence key={`scene-${index}`} durationInFrames={duration}>
              <SceneShell durationInFrames={duration}>
                <SceneRenderer
                  scene={scene}
                  channel={episode.channel}
                  brandTag={episode.brandTag}
                  durationInFrames={duration}
                />
                {scene.voiceover ? <Audio src={staticFile(scene.voiceover)} /> : null}
              </SceneShell>
            </TransitionSeries.Sequence>,
          );
          return elements;
        })}
      </TransitionSeries>
      <ProgressBar />
    </AbsoluteFill>
    </ThemeContext.Provider>
  );
};
