// The chat can occupy the available viewport on a short phone without losing the
// send/close controls. The desktop panel remains anchored next to its launcher.
export const CHAT_PANEL_POSITION =
  'fixed inset-x-2 bottom-[max(0.5rem,env(safe-area-inset-bottom))] z-50 lg:inset-x-auto lg:bottom-24 lg:right-8 lg:w-[420px]';

export const CHAT_PANEL_TOP =
  'top-[max(0.5rem,env(safe-area-inset-top))] lg:top-auto lg:h-[min(35rem,calc(100dvh-7rem))]';

export const CHAT_NOTICE_HEIGHT = 'max-h-[calc(100dvh-2rem)] overflow-y-auto overscroll-contain';
