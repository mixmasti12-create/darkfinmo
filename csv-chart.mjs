const WIDTH = 720;
const HEIGHT = 260;
const PLOT = Object.freeze({ left: 62, top: 16, width: 640, height: 204 });

/** Return deterministic SVG coordinates for a caller-supplied close-price series. */
export function buildCloseChartGeometry(points) {
  if (!Array.isArray(points) || points.length < 2) {
    throw new TypeError("At least two close-price observations are required to draw a chart.");
  }
  const closes = points.map((point, index) => {
    if (!point || typeof point !== "object" || !Number.isFinite(point.close) || point.close <= 0) {
      throw new TypeError("Chart observation " + (index + 1) + " must have a positive finite close.");
    }
    if (typeof point.timestamp !== "string" || !Number.isFinite(Date.parse(point.timestamp))) {
      throw new TypeError("Chart observation " + (index + 1) + " must have a valid timestamp.");
    }
    return point.close;
  });

  const observedMin = Math.min(...closes);
  const observedMax = Math.max(...closes);
  const observedRange = observedMax - observedMin;
  const pad = observedRange > 0 ? observedRange * 0.08 : Math.max(Math.abs(observedMax) * 0.01, 0.5);
  const domainMin = observedMin - pad;
  const domainMax = observedMax + pad;
  const toY = (value) => PLOT.top + (1 - (value - domainMin) / (domainMax - domainMin)) * PLOT.height;
  const plotted = points.map((point, index) => ({
    x: PLOT.left + (index / (points.length - 1)) * PLOT.width,
    y: toY(point.close),
    close: point.close,
    timestamp: point.timestamp
  }));

  return {
    width: WIDTH,
    height: HEIGHT,
    plot: PLOT,
    observedMin,
    observedMax,
    domainMin,
    domainMax,
    points: plotted,
    ticks: [domainMax, (domainMin + domainMax) / 2, domainMin].map((value) => ({
      value,
      y: toY(value)
    })),
    dateLabels: [
      { x: PLOT.left, timestamp: points[0].timestamp },
      { x: PLOT.left + PLOT.width / 2, timestamp: points[Math.floor((points.length - 1) / 2)].timestamp },
      { x: PLOT.left + PLOT.width, timestamp: points[points.length - 1].timestamp }
    ].map((item) => ({ ...item, label: item.timestamp.slice(0, 10) }))
  };
}
