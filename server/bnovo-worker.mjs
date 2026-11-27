import { parentPort, workerData } from 'node:worker_threads';
import { parseBnovo } from './bnovo-parse.mjs';

try {parentPort.postMessage({rows:await parseBnovo(workerData)});}
catch {parentPort.postMessage({error:true});}
