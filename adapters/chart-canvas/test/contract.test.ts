import { chartRendererContract } from '@alpha/contract-tests';
import { CanvasChartRenderer } from '../src/index.ts';

chartRendererContract('canvas (@napi-rs/canvas)', () => new CanvasChartRenderer());
