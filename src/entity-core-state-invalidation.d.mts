export function broadcastEntityCoreStateInvalidation(Channel?: unknown): boolean;

export function subscribeEntityCoreStateInvalidation(
  onInvalidated: () => void,
  Channel?: unknown,
): () => void;
