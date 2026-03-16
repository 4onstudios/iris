export type ChatResponseMessage = {
  message: string;
  isLoading: boolean;
  isBlocked: boolean;
  isComplete: boolean;
};

export const responseHandler = (message: string): ChatResponseMessage => ({
  message: message,
  isLoading: false,
  isBlocked: false,
  isComplete: true,
});
