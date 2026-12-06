import { BrowserCoordinationBusCore } from "../src/coordination-bus/core";

Object.assign(globalThis, {
  __darkfinmoCoordinationBusAcceptance: { BrowserCoordinationBusCore },
});
