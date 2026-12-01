import { ReactionKind, ReactionResult } from '../runtime/orbit-enums.mjs';

/** Start the requested preview, retaining its identity when a custom has no signature. */
export function playPreviewReaction(character, value) {
  const play = () => {
    const result = character.playReaction(value === 'wave' ? ReactionKind.Wave : ReactionKind.Signature);
    return value === 'signature' && result === ReactionResult.Unsupported
      ? character.playReaction(ReactionKind.Wave) : result;
  };
  let result = play();
  if (result === ReactionResult.Busy) {
    // Preview choices replay immediately; the native API otherwise rejects
    // them throughout the previous reaction and its release interval.
    character.setActive(false); character.setActive(true);
    result = play();
  }
  return result;
}

