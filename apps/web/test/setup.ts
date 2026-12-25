import { createElement } from "react";
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach } from "vitest";
import { AppToaster, toasts } from "@/components/app/toast";

// The app mounts one toaster in the root layout (D-68); every test gets one too, so a screen's
// toasts can be asserted as in the app (they render into document.body, which `screen` covers).
beforeEach(() => {
  render(createElement(AppToaster));
});

afterEach(() => {
  act(() => toasts.dismissAll());
  cleanup();
});

// jsdom has no ResizeObserver; Radix tooltips and popovers measure with it.
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};

// jsdom has no pointer capture; Sonner's swipe-to-dismiss calls it on pointer down.
Element.prototype.setPointerCapture ??= function () {};
Element.prototype.releasePointerCapture ??= function () {};
Element.prototype.hasPointerCapture ??= function () {
  return false;
};
