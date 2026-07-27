export const STREAMING_SCROLL_UNLOCK_GRACE_PX = 48;

export const isAtBottomPosition = (
  scrollTop: number,
  clientHeight: number,
  scrollHeight: number,
  threshold = 6,
): boolean => scrollTop + clientHeight >= scrollHeight - threshold;

export const shouldKeepScrollLockDuringStreamingDrift = ({
  atBottom,
  isGenerating,
  wasScrollLocked,
  scrollTop,
  clientHeight,
  scrollHeight,
  gracePx = STREAMING_SCROLL_UNLOCK_GRACE_PX,
}: {
  atBottom: boolean;
  isGenerating: boolean;
  wasScrollLocked: boolean;
  scrollTop: number;
  clientHeight: number;
  scrollHeight: number;
  gracePx?: number;
}): boolean => {
  if (atBottom || !isGenerating || !wasScrollLocked) {
    return false;
  }

  const distanceFromBottom = Math.max(0, scrollHeight - (scrollTop + clientHeight));
  return distanceFromBottom <= gracePx;
};