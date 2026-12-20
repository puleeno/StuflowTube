import React from 'react';
import {useCurrentFrame, interpolate} from 'remotion';
import {fonts, useTheme} from '../theme';
import {useLayout} from '../layout';

type Props = {
  channel: string;
  tag: string;
};

/** Logo và tên kênh ở góc trên bên trái. */
export const BrandBug: React.FC<Props> = ({channel, tag}) => {
  const frame = useCurrentFrame();
  const {s, isPortrait} = useLayout();
  const colors = useTheme();
  const opacity = interpolate(frame, [10, 30], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });

  return (
    <div
      style={{
        position: 'absolute',
        top: isPortrait ? 150 : 56 * s,
        left: isPortrait ? 70 : 110 * s,
        display: 'flex',
        alignItems: 'center',
        gap: 16 * s,
        opacity,
      }}
    >
      <svg width={52 * s} height={52 * s} viewBox="0 0 52 52" fill="none">
        <circle cx="26" cy="26" r="26" fill={colors.gold} />
        <path
          d="M10 29c5 0 5-6 10-6s5 6 10 6 5-6 10-6v8c-5 0-5 6-10 6s-5-6-10-6-5 6-10 6v-8z"
          fill={colors.ink}
        />
        <path d="M14 20c4-2 7-2 11-1" stroke={colors.ink} strokeWidth="2.5" strokeLinecap="round" />
      </svg>
      <div style={{display: 'flex', flexDirection: 'column'}}>
        <span
          style={{
            fontFamily: fonts.heading,
            fontWeight: 700,
            fontSize: 26 * s,
            color: colors.cream,
            letterSpacing: '0.04em',
            textTransform: 'uppercase',
          }}
        >
          {channel}
        </span>
        <span
          style={{
            fontFamily: fonts.body,
            fontSize: 16 * s,
            letterSpacing: '0.22em',
            textTransform: 'uppercase',
            color: colors.goldSoft,
          }}
        >
          {tag}
        </span>
      </div>
    </div>
  );
};
