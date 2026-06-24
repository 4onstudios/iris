export type AnyRecord = Record<string, any>;

export type ChatToolResult = {
  tool?: string;
  name?: string;
  args?: AnyRecord;
  status?: string;
  result?: AnyRecord | null;
};
