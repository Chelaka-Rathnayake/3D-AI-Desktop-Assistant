import React from 'react';
import type { SpeechMessage } from '../types/companion';

interface SpeechBubbleProps {
  message: SpeechMessage | null;
  appName: string;
  onDismiss: () => void;
  onInteractiveEnter: () => void;
  onInteractiveLeave: () => void;
}

export const SpeechBubble: React.FC<SpeechBubbleProps> = ({
  message,
  appName,
  onDismiss,
  onInteractiveEnter,
  onInteractiveLeave,
}) => {
  if (!message) {
    return <div className="speech-slot" aria-hidden="true" />;
  }

  return (
    <div className="speech-slot">
      <button
        type="button"
        className={`speech-bubble ${message.tone === 'thought' ? 'speech-bubble--thought' : ''}`}
        onClick={onDismiss}
        onMouseEnter={onInteractiveEnter}
        onMouseLeave={onInteractiveLeave}
        title="Click to dismiss"
      >
        <span className="speech-bubble__header">
          <span className="speech-bubble__dot" />
          <span className="speech-bubble__name">{appName}</span>
        </span>
        <span className="speech-bubble__text">{message.text}</span>
      </button>
    </div>
  );
};
