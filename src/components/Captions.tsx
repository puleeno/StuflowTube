import React from 'react';
import {interpolate, spring, useCurrentFrame, useVideoConfig} from 'remotion';
import {fonts, hexToRgb, useTheme} from '../theme';
import {useLayout} from '../layout';

type Props = {
  lines: string[];
  durationInFrames: number;
  /** Thời gian trễ trước khi phụ đề bắt đầu, tính bằng frame. */
  delay?: number;
  align?: 'left' | 'center';
  /** Vị trí đáy, tính theo tỉ lệ khung ngang (sẽ tự đổi cho khung dọc). */
  bottom?: number;
};

const splitWords = (line: string) => line.split(/\s+/).filter(Boolean);

/** Phụ đề từng dòng, các từ hiện lên lần lượt. */
export const Captions: React.FC<Props> = ({lines, durationInFrames, delay = 0, align = 'left', bottom = 110}) => {
  const frame = useCurrentFrame();
  const {fps} = useVideoConfig();
  const {s, fs, isPortrait, width} = useLayout();
  const colors = useTheme();

  if (lines.length === 0) {
    return null;
  }

  const start = delay + Math.round(fps * 0.4);
  const end = Math.round(durationInFrames * 0.9);
  const span = Math.max(1, end - start) / lines.length;
  const local = frame - start;

  if (local < 0) {
    return null;
  }

  const index = Math.min(lines.length - 1, Math.floor(local / span));
  const lineFrame = local - index * span;
  const lineOpacity = interpolate(lineFrame, [0, 8], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });

  const words = splitWords(lines[index]);
  const margin = isPortrait ? 70 : 110 * s;

  return (
    <div
      style={{
        position: 'absolute',
        left: align === 'center' || isPortrait ? margin : 110 * s,
        right: align === 'center' || isPortrait ? margin : 110 * s,
        bottom: isPortrait ? 260 : bottom * s,
        display: 'flex',
        justifyContent: align === 'center' || isPortrait ? 'center' : 'flex-start',
        opacity: lineOpacity,
      }}
    >
      <div
        style={{
          maxWidth: isPortrait ? width - margin * 2 : 1360 * s,
          padding: `${18 * fs}px ${30 * fs}px`,
          borderRadius: 18 * s,
          background: `rgba(${hexToRgb(colors.ink)}, 0.62)`,
          borderLeft: align === 'center' || isPortrait ? 'none' : `${6 * s}px solid ${colors.gold}`,
          textAlign: align === 'center' || isPortrait ? 'center' : 'left',
        }}
      >
        <span
          style={{
            fontFamily: fonts.body,
            fontSize: 44 * fs,
            lineHeight: 1.35,
            color: colors.cream,
            fontWeight: 600,
          }}
        >
          {words.map((word, i) => {
            const appear = spring({
              frame: lineFrame - i * 1.6,
              fps,
              config: {damping: 200, stiffness: 180},
            });
            return (
              <span
                key={`${index}-${i}`}
                style={{
                  display: 'inline-block',
                  marginRight: '0.28em',
                  opacity: appear,
                  transform: `translateY(${interpolate(appear, [0, 1], [14, 0])}px)`,
                }}
              >
                {word}
              </span>
            );
          })}
        </span>
      </div>
    </div>
  );
};
