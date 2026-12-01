import React from 'react';
import type {
  CompanionExpression,
  CompanionState,
  FacingDirection,
} from '../types/companion';

interface AnimeAvatarProps {
  state: CompanionState;
  facing: FacingDirection;
  expression: CompanionExpression;
  isBlinking: boolean;
  gazeX: number;
  gazeY: number;
  scale?: number;
  appName: string;
}

export const AnimeAvatar: React.FC<AnimeAvatarProps> = ({
  state,
  facing,
  expression,
  isBlinking,
  gazeX,
  gazeY,
  scale = 1,
  appName,
}) => {
  // Clamp pupil offset so eyes stay naturally inside the eye whites
  const px = Math.max(-2.6, Math.min(2.6, gazeX));
  const py = Math.max(-1.8, Math.min(1.8, gazeY));

  const stateClass =
    state === 'WALKING'
      ? 'avatar--walking'
      : state === 'REACTING' || state === 'HAPPY' || state === 'SURPRISED'
        ? 'avatar--reacting'
        : state === 'DRAGGING'
          ? 'avatar--dragging'
          : 'avatar--idle';

  const facingClass = facing === 'right' ? 'avatar--facing-right' : 'avatar--facing-left';
  const eyesClosed = isBlinking || expression === 'sleeping' || state === 'SLEEPING';
  const isAngry = expression === 'annoyed' || expression === 'angry';
  const isSad = expression === 'sad';

  return (
    <div
      className={`avatar-wrapper ${stateClass} ${facingClass}`}
      style={{ '--avatar-scale': scale } as React.CSSProperties}
      aria-label={appName}
    >
      <svg
        viewBox="0 0 180 245"
        width="176"
        height="240"
        className="avatar-svg"
        role="img"
        aria-label={`${appName} anime desktop companion`}
      >
        <defs>
          <linearGradient id="hairMain" x1="0" y1="0" x2="0.4" y2="1">
            <stop offset="0%" stopColor="#3b3678" />
            <stop offset="52%" stopColor="#262354" />
            <stop offset="100%" stopColor="#18163b" />
          </linearGradient>

          <linearGradient id="hairHighlight" x1="0" y1="0" x2="1" y2="0.4">
            <stop offset="0%" stopColor="#8be9fd" stopOpacity="0.1" />
            <stop offset="50%" stopColor="#a78bfa" stopOpacity="0.55" />
            <stop offset="100%" stopColor="#38d9f5" stopOpacity="0.15" />
          </linearGradient>

          <linearGradient id="skinTone" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#fff1e8" />
            <stop offset="100%" stopColor="#f8d8c8" />
          </linearGradient>

          <linearGradient id="irisGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#241c5e" />
            <stop offset="50%" stopColor="#38bdf8" />
            <stop offset="100%" stopColor="#a5f3fc" />
          </linearGradient>

          <linearGradient id="jacketGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#1e2747" />
            <stop offset="100%" stopColor="#10162c" />
          </linearGradient>

          <linearGradient id="skirtGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#2d3363" />
            <stop offset="100%" stopColor="#191e40" />
          </linearGradient>

          <linearGradient id="cyanAccent" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#38d9f5" />
            <stop offset="100%" stopColor="#a78bfa" />
          </linearGradient>

          <radialGradient id="groundShadow" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#090d1a" stopOpacity="0.52" />
            <stop offset="70%" stopColor="#090d1a" stopOpacity="0.18" />
            <stop offset="100%" stopColor="#090d1a" stopOpacity="0" />
          </radialGradient>
        </defs>

        {/* Ground contact shadow */}
        <ellipse cx="90" cy="234" rx="40" ry="7" fill="url(#groundShadow)" className="avatar-shadow" />

        {/* Whole character articulated body */}
        <g className="avatar-body">
          {/* Back long hair layer */}
          <g className="avatar-back-hair">
            <path
              d="M52 55 C41 82, 42 132, 49 165 C55 156, 61 153, 66 158 C73 163, 107 163, 114 158 C119 153, 125 156, 131 165 C138 132, 139 82, 128 55 Z"
              fill="url(#hairMain)"
              stroke="#12112b"
              strokeWidth="1.6"
              strokeLinejoin="round"
            />
          </g>

          {/* Back leg (left) */}
          <g className="avatar-leg avatar-leg--left">
            <path
              d="M75 166 L73 206 L84 206 L86 166 Z"
              fill="url(#skinTone)"
              stroke="#3b2f45"
              strokeWidth="1.3"
            />
            {/* Knee-high futuristic sock */}
            <path
              d="M73 190 L72 217 L85 217 L84 190 Z"
              fill="#171d36"
              stroke="#101426"
              strokeWidth="1.3"
            />
            <line x1="73" y1="193" x2="84" y2="193" stroke="#38d9f5" strokeWidth="1.6" />
            {/* Futuristic sneaker/boot */}
            <path
              d="M71 215 L86 215 L87 224 C87 227, 84 228, 80 228 L68 228 C66 228, 65 225, 67 222 Z"
              fill="#11172b"
              stroke="#38d9f5"
              strokeWidth="1.4"
              strokeLinejoin="round"
            />
          </g>

          {/* Front leg (right) */}
          <g className="avatar-leg avatar-leg--right">
            <path
              d="M94 166 L96 206 L107 206 L105 166 Z"
              fill="url(#skinTone)"
              stroke="#3b2f45"
              strokeWidth="1.3"
            />
            {/* Knee-high futuristic sock */}
            <path
              d="M96 190 L95 217 L108 217 L107 190 Z"
              fill="#171d36"
              stroke="#101426"
              strokeWidth="1.3"
            />
            <line x1="96" y1="193" x2="107" y2="193" stroke="#38d9f5" strokeWidth="1.6" />
            {/* Futuristic sneaker/boot */}
            <path
              d="M94 215 L109 215 L113 222 C115 225, 114 228, 111 228 L99 228 C95 228, 93 227, 93 224 Z"
              fill="#11172b"
              stroke="#38d9f5"
              strokeWidth="1.4"
              strokeLinejoin="round"
            />
          </g>

          {/* Back arm (left) */}
          <g className="avatar-arm avatar-arm--left">
            <path
              d="M68 112 C58 124, 54 142, 57 156 L66 155 C66 142, 68 128, 74 118 Z"
              fill="url(#jacketGrad)"
              stroke="#0f1529"
              strokeWidth="1.4"
              strokeLinejoin="round"
            />
            <line x1="57" y1="150" x2="66" y2="149" stroke="#38d9f5" strokeWidth="1.6" />
            <circle cx="61" cy="159" r="5" fill="url(#skinTone)" stroke="#3b2f45" strokeWidth="1.2" />
          </g>

          {/* Torso & Pleated Skirt */}
          <g className="avatar-torso">
            {/* Pleated skirt */}
            <path
              d="M71 146 L109 146 L119 175 C106 180, 74 180, 61 175 Z"
              fill="url(#skirtGrad)"
              stroke="#0f1429"
              strokeWidth="1.5"
              strokeLinejoin="round"
            />
            {/* Skirt pleats */}
            <path
              d="M80 148 L76 177 M90 148 L90 178 M100 148 L104 177"
              stroke="#121633"
              strokeWidth="1.2"
              opacity="0.85"
            />
            <path
              d="M63 171 C77 175, 103 175, 117 171"
              fill="none"
              stroke="url(#cyanAccent)"
              strokeWidth="1.7"
              opacity="0.9"
            />

            {/* Inner white/lavender top */}
            <path
              d="M75 108 L105 108 L108 147 L72 147 Z"
              fill="#e2e8f8"
              stroke="#1c2340"
              strokeWidth="1.3"
            />
            {/* Tech tie / ribbon accent */}
            <path
              d="M86 112 L94 112 L92 128 L90 132 L88 128 Z"
              fill="url(#cyanAccent)"
            />

            {/* Cropped dark techwear jacket panels */}
            <path
              d="M70 107 L85 109 L83 142 L68 140 Z"
              fill="url(#jacketGrad)"
              stroke="#0c1122"
              strokeWidth="1.4"
              strokeLinejoin="round"
            />
            <path
              d="M110 107 L95 109 L97 142 L112 140 Z"
              fill="url(#jacketGrad)"
              stroke="#0c1122"
              strokeWidth="1.4"
              strokeLinejoin="round"
            />
            {/* Glowing cyan collar lapel trim */}
            <path
              d="M76 107 L84 118 M104 107 L96 118"
              stroke="#38d9f5"
              strokeWidth="1.7"
              strokeLinecap="round"
            />

            {/* Neck */}
            <rect x="84" y="96" width="12" height="14" rx="5" fill="url(#skinTone)" />
            {/* Collar choker */}
            <path d="M84 103 Q90 106 96 103" fill="none" stroke="#181f3a" strokeWidth="2.8" />
            <circle cx="90" cy="105" r="1.8" fill="#38d9f5" />
          </g>

          {/* Front arm (right) */}
          <g className="avatar-arm avatar-arm--right">
            <path
              d="M112 112 C122 124, 126 142, 123 156 L114 155 C114 142, 112 128, 106 118 Z"
              fill="url(#jacketGrad)"
              stroke="#0f1529"
              strokeWidth="1.4"
              strokeLinejoin="round"
            />
            <line x1="114" y1="149" x2="123" y2="150" stroke="#38d9f5" strokeWidth="1.6" />
            <circle cx="119" cy="159" r="5" fill="url(#skinTone)" stroke="#3b2f45" strokeWidth="1.2" />
          </g>

          {/* Head & Face */}
          <g className="avatar-head">
            {/* Ahoge (expressive bouncing hair strand) */}
            <path
              d="M89 24 C86 12, 99 8, 106 16 C98 15, 93 19, 93 26"
              fill="none"
              stroke="#3b3678"
              strokeWidth="3.2"
              strokeLinecap="round"
              className="avatar-ahoge"
            />

            {/* Main head dome hair */}
            <path
              d="M49 67 C48 35, 68 22, 90 22 C112 22, 132 35, 131 67 C127 52, 115 44, 90 44 C65 44, 53 52, 49 67 Z"
              fill="url(#hairMain)"
              stroke="#12112b"
              strokeWidth="1.6"
            />

            {/* Face contour (classic anime chin) */}
            <path
              d="M57 59 C57 44, 123 44, 123 59 C123 79, 116 92, 101 99 C94 102, 86 102, 79 99 C64 92, 57 79, 57 59 Z"
              fill="url(#skinTone)"
              stroke="#3b2f45"
              strokeWidth="1.4"
            />

            {/* Soft anime cheek blush */}
            <ellipse
              cx="67"
              cy="81"
              rx="6.2"
              ry="3"
              fill="#f472b6"
              opacity={expression === 'happy' || expression === 'surprised' ? 0.42 : 0.22}
            />
            <ellipse
              cx="113"
              cy="81"
              rx="6.2"
              ry="3"
              fill="#f472b6"
              opacity={expression === 'happy' || expression === 'surprised' ? 0.42 : 0.22}
            />

            {/* Eyes */}
            <g className="avatar-eyes">
              {eyesClosed ? (
                <>
                  <path
                    d="M66 72 Q73 76 80 72"
                    fill="none"
                    stroke="#1c1938"
                    strokeWidth="2.4"
                    strokeLinecap="round"
                  />
                  <path
                    d="M100 72 Q107 76 114 72"
                    fill="none"
                    stroke="#1c1938"
                    strokeWidth="2.4"
                    strokeLinecap="round"
                  />
                </>
              ) : expression === 'happy' ? (
                <>
                  <path
                    d="M66 73 Q73 66 80 73"
                    fill="none"
                    stroke="#1c1938"
                    strokeWidth="2.5"
                    strokeLinecap="round"
                  />
                  <path
                    d="M100 73 Q107 66 114 73"
                    fill="none"
                    stroke="#1c1938"
                    strokeWidth="2.5"
                    strokeLinecap="round"
                  />
                </>
              ) : (
                <>
                  {/* Left eye */}
                  <g>
                    <ellipse cx="73" cy="71" rx="7.6" ry="8.4" fill="#ffffff" />
                    <g transform={`translate(${px}, ${py})`}>
                      <ellipse cx="73" cy="71.8" rx="5.5" ry="6.8" fill="url(#irisGrad)" />
                      <ellipse cx="73" cy="71.6" rx="2.6" ry="3.4" fill="#131036" />
                      <circle cx="70.6" cy="68.5" r="2.1" fill="#ffffff" />
                      <circle cx="75.5" cy="74.4" r="1.1" fill="#e0f2fe" />
                    </g>
                    {/* Upper lash */}
                    <path
                      d={
                        expression === 'smug' || expression === 'thinking'
                          ? 'M64.5 67.5 Q73 66.5 81.5 68.5'
                          : 'M64.5 67.5 Q73 60.5 81.5 67'
                      }
                      fill="none"
                      stroke="#181533"
                      strokeWidth="2.8"
                      strokeLinecap="round"
                    />
                    <path
                      d="M67 79 Q73 80.5 79 78.8"
                      fill="none"
                      stroke="#3b2f45"
                      strokeWidth="1"
                      opacity="0.5"
                    />
                  </g>

                  {/* Right eye */}
                  <g>
                    <ellipse cx="107" cy="71" rx="7.6" ry="8.4" fill="#ffffff" />
                    <g transform={`translate(${px}, ${py})`}>
                      <ellipse cx="107" cy="71.8" rx="5.5" ry="6.8" fill="url(#irisGrad)" />
                      <ellipse cx="107" cy="71.6" rx="2.6" ry="3.4" fill="#131036" />
                      <circle cx="104.6" cy="68.5" r="2.1" fill="#ffffff" />
                      <circle cx="109.5" cy="74.4" r="1.1" fill="#e0f2fe" />
                    </g>
                    {/* Upper lash */}
                    <path
                      d={
                        expression === 'smug' || expression === 'thinking'
                          ? 'M98.5 68.5 Q107 66.5 115.5 67.5'
                          : 'M98.5 67 Q107 60.5 115.5 67.5'
                      }
                      fill="none"
                      stroke="#181533"
                      strokeWidth="2.8"
                      strokeLinecap="round"
                    />
                    <path
                      d="M101 78.8 Q107 80.5 113 79"
                      fill="none"
                      stroke="#3b2f45"
                      strokeWidth="1"
                      opacity="0.5"
                    />
                  </g>
                </>
              )}
            </g>

            {/* Eyebrows */}
            {isAngry ? (
              <>
                <path d="M66 59 L79 62.5" stroke="#1f1b45" strokeWidth="2.1" strokeLinecap="round" />
                <path d="M114 59 L101 62.5" stroke="#1f1b45" strokeWidth="2.1" strokeLinecap="round" />
              </>
            ) : isSad || expression === 'confused' ? (
              <>
                <path d="M66 61.5 L79 58.5" stroke="#1f1b45" strokeWidth="1.9" strokeLinecap="round" />
                <path d="M114 61.5 L101 58.5" stroke="#1f1b45" strokeWidth="1.9" strokeLinecap="round" />
              </>
            ) : expression === 'surprised' ? (
              <>
                <path d="M66 57.5 Q73 54 79 57" fill="none" stroke="#1f1b45" strokeWidth="1.9" strokeLinecap="round" />
                <path d="M101 57 Q107 54 114 57.5" fill="none" stroke="#1f1b45" strokeWidth="1.9" strokeLinecap="round" />
              </>
            ) : expression === 'smug' || expression === 'thinking' ? (
              <>
                <path d="M66 60 Q73 58 79 60.5" fill="none" stroke="#1f1b45" strokeWidth="1.9" strokeLinecap="round" />
                <path d="M101 59.5 Q107 56.5 114 59" fill="none" stroke="#1f1b45" strokeWidth="1.9" strokeLinecap="round" />
              </>
            ) : (
              <>
                <path d="M66 59.5 Q73 57.5 79 59.5" fill="none" stroke="#1f1b45" strokeWidth="1.8" strokeLinecap="round" />
                <path d="M101 59.5 Q107 57.5 114 59.5" fill="none" stroke="#1f1b45" strokeWidth="1.8" strokeLinecap="round" />
              </>
            )}

            {/* Subtle anime nose dot */}
            <path d="M89.5 79 L90.8 81" stroke="#b58376" strokeWidth="1.2" strokeLinecap="round" />

            {/* Mouth by expression */}
            {expression === 'happy' ? (
              <path
                d="M84 87.5 Q90 94.5 96 87.5 Z"
                fill="#ec7095"
                stroke="#4a2c3a"
                strokeWidth="1.3"
                strokeLinejoin="round"
              />
            ) : expression === 'surprised' || expression === 'talking' ? (
              <ellipse cx="90" cy="89.5" rx="3.4" ry="4.2" fill="#ec7095" stroke="#4a2c3a" strokeWidth="1.3" />
            ) : expression === 'smug' ? (
              <path
                d="M85 89 Q91 91.5 96 87"
                fill="none"
                stroke="#4a2c3a"
                strokeWidth="1.7"
                strokeLinecap="round"
              />
            ) : isAngry || isSad ? (
              <path
                d="M85 90.5 Q90 87.5 95 90.5"
                fill="none"
                stroke="#4a2c3a"
                strokeWidth="1.7"
                strokeLinecap="round"
              />
            ) : expression === 'confused' || expression === 'thinking' ? (
              <path
                d="M86 89.5 Q88.5 88 90.5 89.5 T94.5 89"
                fill="none"
                stroke="#4a2c3a"
                strokeWidth="1.6"
                strokeLinecap="round"
              />
            ) : (
              <path
                d="M86 88.5 Q90 91.5 94 88.5"
                fill="none"
                stroke="#4a2c3a"
                strokeWidth="1.6"
                strokeLinecap="round"
              />
            )}

            {/* Front anime bangs & side locks */}
            <path
              d="M50 63 C50 40, 68 25, 90 25 C112 25, 130 40, 130 63
                 C127 52, 121 47, 117 59 C114 50, 108 46, 102 61
                 C97 49, 92 46, 88 61 C83 47, 76 47, 71 60
                 C67 48, 60 51, 56 61 Z"
              fill="url(#hairMain)"
              stroke="#12112b"
              strokeWidth="1.4"
              strokeLinejoin="round"
            />
            {/* Hair sheen highlight halo */}
            <path
              d="M64 42 Q90 34 116 42 Q90 40 64 42 Z"
              fill="url(#hairHighlight)"
            />

            {/* Side locks framing face */}
            <path
              d="M51 56 C46 76, 48 100, 56 116 C59 102, 59 83, 60 66 Z"
              fill="url(#hairMain)"
              stroke="#12112b"
              strokeWidth="1.4"
              strokeLinejoin="round"
            />
            <path
              d="M129 56 C134 76, 132 100, 124 116 C121 102, 121 83, 120 66 Z"
              fill="url(#hairMain)"
              stroke="#12112b"
              strokeWidth="1.4"
              strokeLinejoin="round"
            />

            {/* Futuristic twin cyan hair clips */}
            <rect
              x="56"
              y="50"
              width="11"
              height="3.2"
              rx="1.6"
              transform="rotate(-18 61 51)"
              fill="#38d9f5"
            />
            <rect
              x="58"
              y="54.5"
              width="8"
              height="2.4"
              rx="1.2"
              transform="rotate(-18 62 55)"
              fill="#a78bfa"
            />
          </g>
        </g>
      </svg>
    </div>
  );
};
