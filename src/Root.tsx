import React from 'react';
import {Composition} from 'remotion';
import {demoEpisode} from './data/episode';
import {shortEpisode} from './data/short';
import {EpisodeVideo, episodeDurationInFrames} from './Video';
import type {Episode} from './types';

const calcMetadata = ({props}: {props: {episode: Episode}}) => ({
  durationInFrames: episodeDurationInFrames(props.episode),
  fps: props.episode.fps,
  width: props.episode.width,
  height: props.episode.height,
});

export const RemotionRoot: React.FC = () => {
  return (
    <>
      {/* Video ngang 16:9 cho YouTube */}
      <Composition
        id="AmThucSongNuoc"
        component={EpisodeVideo}
        durationInFrames={episodeDurationInFrames(demoEpisode)}
        fps={demoEpisode.fps}
        width={demoEpisode.width}
        height={demoEpisode.height}
        defaultProps={{episode: demoEpisode}}
        calculateMetadata={calcMetadata}
      />

      {/* Video dọc 9:16 cho YouTube Shorts, TikTok, Reels */}
      <Composition
        id="AmThucShort"
        component={EpisodeVideo}
        durationInFrames={episodeDurationInFrames(shortEpisode)}
        fps={shortEpisode.fps}
        width={shortEpisode.width}
        height={shortEpisode.height}
        defaultProps={{episode: shortEpisode}}
        calculateMetadata={calcMetadata}
      />
    </>
  );
};
