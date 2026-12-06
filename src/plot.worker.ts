import { calculatePlot, type Plot } from './math';
self.onmessage = (event: MessageEvent<{ id: number; model: Plot }>) => {
  const { id, model } = event.data;
  self.postMessage({ id, result: calculatePlot(model) });
};
