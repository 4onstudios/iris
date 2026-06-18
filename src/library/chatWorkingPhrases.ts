export const CHAT_WORKING_FUN_MESSAGES = [
  "Bribing the hamster",
  "Reticulating splines",
  "Untangling the spaghetti",
  "Communing with the codebase",
] as const;

const FUN_WORKING_MESSAGE_RATE = 50;

export const pickChatWorkingFunMessage = (seed: number): string => {
  if (!Number.isFinite(seed)) {
    return CHAT_WORKING_FUN_MESSAGES[0];
  }

  const normalizedSeed = Math.abs(Math.trunc(seed));
  return CHAT_WORKING_FUN_MESSAGES[
    normalizedSeed % CHAT_WORKING_FUN_MESSAGES.length
  ];
};

export const maybePickFunWorkingMessage = (
  random: () => number = Math.random,
): string | undefined => {
  if (Math.floor(random() * FUN_WORKING_MESSAGE_RATE) !== 0) {
    return undefined;
  }

  return CHAT_WORKING_FUN_MESSAGES[
    Math.floor(random() * CHAT_WORKING_FUN_MESSAGES.length)
  ];
};
