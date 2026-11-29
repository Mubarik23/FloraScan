import * as ort from "onnxruntime-web/wasm";
import { CLASSES, formatPrediction } from "./diseaseInfo.js";

// Single-threaded WASM works everywhere without requiring Cross-Origin-Opener-Policy headers
ort.env.wasm.numThreads = 1;

const MODEL_URL = "/model/plant_model.onnx";
const INPUT_SIZE = 224;
const MEAN = [0.485, 0.456, 0.406];
const STD = [0.229, 0.224, 0.225];

let sessionPromise = null;

async function getSession() {
  if (!sessionPromise) {
    sessionPromise = ort.InferenceSession.create(MODEL_URL, {
      executionProviders: ["wasm"],
      graphOptimizationLevel: "all",
    }).catch((err) => {
      sessionPromise = null;
      throw err;
    });
  }
  return sessionPromise;
}

function imageDataUrlToTensor(dataUrl) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement("canvas");
      canvas.width = INPUT_SIZE;
      canvas.height = INPUT_SIZE;
      const ctx = canvas.getContext("2d");
      ctx.drawImage(img, 0, 0, INPUT_SIZE, INPUT_SIZE);

      const { data } = ctx.getImageData(0, 0, INPUT_SIZE, INPUT_SIZE);
      const area = INPUT_SIZE * INPUT_SIZE;
      const floatData = new Float32Array(3 * area);

      for (let i = 0; i < area; i++) {
        const r = data[i * 4] / 255.0;
        const g = data[i * 4 + 1] / 255.0;
        const b = data[i * 4 + 2] / 255.0;

        floatData[i] = (r - MEAN[0]) / STD[0];
        floatData[area + i] = (g - MEAN[1]) / STD[1];
        floatData[2 * area + i] = (b - MEAN[2]) / STD[2];
      }

      resolve(new ort.Tensor("float32", floatData, [1, 3, INPUT_SIZE, INPUT_SIZE]));
    };
    img.onerror = () => reject(new Error("Could not decode image for ONNX inference"));
    img.src = dataUrl;
  });
}

function softmax(logits) {
  let max = -Infinity;
  for (let i = 0; i < logits.length; i++) {
    if (logits[i] > max) max = logits[i];
  }
  const exps = new Float32Array(logits.length);
  let sum = 0;
  for (let i = 0; i < logits.length; i++) {
    const e = Math.exp(logits[i] - max);
    exps[i] = e;
    sum += e;
  }
  for (let i = 0; i < exps.length; i++) {
    exps[i] /= sum;
  }
  return exps;
}

export async function diagnoseWithTrainedModel(dataUrl) {
  const session = await getSession();
  const inputTensor = await imageDataUrlToTensor(dataUrl);

  const inputName = session.inputNames[0];
  const outputName = session.outputNames[0];
  const feeds = { [inputName]: inputTensor };

  const results = await session.run(feeds);
  const logits = results[outputName].data;
  const probs = softmax(logits);

  const ranked = Array.from(probs)
    .map((prob, index) => ({ index, prob, rawClass: CLASSES[index] }))
    .sort((a, b) => b.prob - a.prob);

  const top5 = ranked.slice(0, 5).map((item) => {
    const [c, d = ""] = item.rawClass.split("___");
    const label = `${c.replace(/_\(.*?\)/g, "").replace(/_/g, " ")} · ${d.replace(/_/g, " ")}`.trim();
    return {
      label,
      confidence: Math.round(item.prob * 1000) / 10,
    };
  });

  const best = ranked[0];
  const bestConf = Math.round(best.prob * 1000) / 10;
  return formatPrediction(best.rawClass, bestConf, top5);
}
