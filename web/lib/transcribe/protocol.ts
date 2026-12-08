// The messages between the page and the speech worker.
export type ToWorker =
  { type: "load" } | { type: "transcribe"; id: number; audio: Float32Array };

export type FromWorker =
  | { type: "progress"; percent: number }
  | { type: "ready" }
  | { type: "result"; id: number; text: string }
  | {
      type: "error";
      stage: "load" | "transcribe";
      id?: number;
      message: string;
    };
