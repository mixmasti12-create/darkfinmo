import test from "node:test";
import assert from "node:assert/strict";
import {
  broadcastEntityCoreStateInvalidation,
  subscribeEntityCoreStateInvalidation,
} from "../src/entity-core-state-invalidation.mjs";

function createFakeBroadcastChannel() {
  const channels = new Map();
  class FakeBroadcastChannel {
    constructor(name) {
      this.name = name;
      this.closed = false;
      this.listeners = new Set();
      this.onmessage = null;
      const peers = channels.get(name) ?? new Set();
      peers.add(this);
      channels.set(name, peers);
    }

    addEventListener(type, listener) {
      if (type === "message") this.listeners.add(listener);
    }

    removeEventListener(type, listener) {
      if (type === "message") this.listeners.delete(listener);
    }

    postMessage(data) {
      if (this.closed) throw new Error("channel is closed");
      for (const peer of channels.get(this.name) ?? []) {
        if (peer === this || peer.closed) continue;
        const event = { data: structuredClone(data) };
        for (const listener of peer.listeners) listener(event);
        peer.onmessage?.(event);
      }
    }

    close() {
      if (this.closed) return;
      this.closed = true;
      channels.get(this.name)?.delete(this);
    }
  }
  return { FakeBroadcastChannel, channels };
}

test("Entity Core recovery invalidation broadcasts only a metadata-only refresh signal", () => {
  const { FakeBroadcastChannel, channels } = createFakeBroadcastChannel();
  let invalidations = 0;
  const unsubscribe = subscribeEntityCoreStateInvalidation(() => {
    invalidations += 1;
  }, FakeBroadcastChannel);

  assert.equal(broadcastEntityCoreStateInvalidation(FakeBroadcastChannel), true);
  assert.equal(invalidations, 1);
  assert.equal(channels.get("darkfinmo:entity-core-state").size, 1);
  unsubscribe();
  assert.equal(channels.get("darkfinmo:entity-core-state").size, 0);
});

test("Entity Core recovery invalidation ignores unrelated messages and unsubscribes cleanly", () => {
  const { FakeBroadcastChannel, channels } = createFakeBroadcastChannel();
  let invalidations = 0;
  const unsubscribe = subscribeEntityCoreStateInvalidation(() => {
    invalidations += 1;
  }, FakeBroadcastChannel);

  const sender = new FakeBroadcastChannel("darkfinmo:entity-core-state");
  sender.postMessage({ type: "other-event", version: 1 });
  sender.postMessage({ type: "entity-core-state-invalidated", version: 2 });
  assert.equal(invalidations, 0);

  sender.postMessage({ type: "entity-core-state-invalidated", version: 1 });
  assert.equal(invalidations, 1);

  unsubscribe();
  sender.postMessage({ type: "entity-core-state-invalidated", version: 1 });
  assert.equal(invalidations, 1);
  sender.close();
  assert.equal(channels.get("darkfinmo:entity-core-state").size, 0);
});

test("Entity Core recovery invalidation fails safely when BroadcastChannel is unavailable", () => {
  assert.equal(broadcastEntityCoreStateInvalidation(null), false);
  assert.equal(typeof subscribeEntityCoreStateInvalidation(() => {}, null), "function");
  assert.equal(subscribeEntityCoreStateInvalidation(null, class {} ) instanceof Function, true);
});
