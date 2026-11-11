import { parseNumeric } from "./dataset-profile.js";

export const ML_LIMITS = Object.freeze({
  maxRows: 5_000,
  maxFeatures: 10,
  maxClasses: 8,
  minRows: 20,
  minTrainRows: 10,
  minTestRows: 5,
});

function mean(values) {
  return values.length ? values.reduce((total, value) => total + value, 0) / values.length : 0;
}

function seededRandom(seed) {
  let state = seed >>> 0;
  return () => {
    state = (1664525 * state + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

function shuffle(values, random) {
  const result = [...values];
  for (let index = result.length - 1; index > 0; index -= 1) {
    const swapIndex = Math.floor(random() * (index + 1));
    [result[index], result[swapIndex]] = [result[swapIndex], result[index]];
  }
  return result;
}

function splitExamples(examples, method, testFraction, seed, stratify = false) {
  if (method === "chronological") {
    const splitAt = Math.floor(examples.length * (1 - testFraction));
    return { train: examples.slice(0, splitAt), test: examples.slice(splitAt), method: "chronological" };
  }

  const random = seededRandom(seed);
  if (stratify) {
    const groups = new Map();
    for (const example of examples) {
      const group = groups.get(example.target) ?? [];
      group.push(example);
      groups.set(example.target, group);
    }
    const train = [];
    const test = [];
    for (const group of groups.values()) {
      const shuffled = shuffle(group, random);
      if (shuffled.length === 1) {
        train.push(shuffled[0]);
        continue;
      }
      const testCount = Math.max(1, Math.min(shuffled.length - 1, Math.round(shuffled.length * testFraction)));
      train.push(...shuffled.slice(0, shuffled.length - testCount));
      test.push(...shuffled.slice(shuffled.length - testCount));
    }
    return { train: shuffle(train, random), test: shuffle(test, random), method: "random-stratified" };
  }

  const shuffled = shuffle(examples, random);
  const splitAt = Math.floor(shuffled.length * (1 - testFraction));
  return { train: shuffled.slice(0, splitAt), test: shuffled.slice(splitAt), method: "random-seeded" };
}

function validateCommon(dataset, options, needsFeatures = true) {
  if (!dataset || !Array.isArray(dataset.rows) || !Array.isArray(dataset.headers)) {
    throw new Error("Import a dataset in Data Studio before running a model.");
  }
  if (dataset.rowCount > ML_LIMITS.maxRows) {
    throw new Error("ML Workbench v1 supports up to " + ML_LIMITS.maxRows.toLocaleString("en-IN") + " rows. Split the dataset before modeling.");
  }
  const targetIndex = dataset.headers.indexOf(options.targetColumn);
  if (targetIndex < 0) throw new Error("Choose a target column that exists in the dataset.");

  const featureNames = options.featureColumns ?? [];
  if (needsFeatures && featureNames.length === 0) throw new Error("Choose at least one numeric feature.");
  if (featureNames.length > ML_LIMITS.maxFeatures) {
    throw new Error("Choose no more than " + ML_LIMITS.maxFeatures + " numeric features.");
  }
  const featureIndices = featureNames.map((name) => dataset.headers.indexOf(name));
  if (featureIndices.some((index) => index < 0)) throw new Error("One or more selected feature columns no longer exist.");
  if (featureIndices.includes(targetIndex)) throw new Error("The target column cannot also be used as a feature.");

  for (let position = 0; position < featureIndices.length; position += 1) {
    const index = featureIndices[position];
    const values = dataset.rows.map((row) => String(row[index] ?? "").trim()).filter(Boolean);
    const valid = values.filter((value) => parseNumeric(value) !== null).length;
    if (!values.length || valid / values.length < 0.9) {
      throw new Error('Feature "' + featureNames[position] + '" is not at least 90% numeric. Choose a numeric feature.');
    }
  }

  const testFraction = Math.max(0.1, Math.min(0.4, options.testFraction ?? 0.2));
  const seed = options.seed ?? 42;
  return { targetIndex, featureIndices, featureNames, testFraction, seed };
}

function fitPreprocessor(trainExamples, featureIndices, featureNames) {
  const featureMeans = [];
  const featureScales = [];
  for (const index of featureIndices) {
    const values = trainExamples.map((example) => parseNumeric(example.row[index])).filter((value) => value !== null);
    if (!values.length) throw new Error("A selected feature has no numeric training values.");
    const featureMean = mean(values);
    const variance = mean(values.map((value) => (value - featureMean) ** 2));
    featureMeans.push(featureMean);
    featureScales.push(Math.sqrt(variance) > 1e-12 ? Math.sqrt(variance) : 1);
  }

  const transform = (example) => [
    1,
    ...featureIndices.map((index, position) => {
      const value = parseNumeric(example.row[index]);
      const imputed = value === null ? featureMeans[position] : value;
      return (imputed - featureMeans[position]) / featureScales[position];
    }),
  ];

  return {
    transform,
    metadata: {
      featureNames: [...featureNames],
      featureMeans,
      featureScales,
      fitRows: trainExamples.length,
      fitOn: "training-only",
    },
  };
}

function solveLinearSystem(matrix, vector) {
  const size = vector.length;
  const augmented = matrix.map((row, index) => [...row, vector[index]]);
  for (let column = 0; column < size; column += 1) {
    let pivot = column;
    for (let row = column + 1; row < size; row += 1) {
      if (Math.abs(augmented[row][column]) > Math.abs(augmented[pivot][column])) pivot = row;
    }
    if (Math.abs(augmented[pivot][column]) < 1e-12) {
      throw new Error("The selected features are singular; remove constant or duplicate features and retry.");
    }
    [augmented[column], augmented[pivot]] = [augmented[pivot], augmented[column]];
    const divisor = augmented[column][column];
    for (let index = column; index <= size; index += 1) augmented[column][index] /= divisor;
    for (let row = 0; row < size; row += 1) {
      if (row === column) continue;
      const factor = augmented[row][column];
      for (let index = column; index <= size; index += 1) {
        augmented[row][index] -= factor * augmented[column][index];
      }
    }
  }
  return augmented.map((row) => row[size]);
}

function fitRidge(trainX, trainY, lambda = 0.001) {
  const dimensions = trainX[0].length;
  const matrix = Array.from({ length: dimensions }, () => new Array(dimensions).fill(0));
  const vector = new Array(dimensions).fill(0);
  for (let sample = 0; sample < trainX.length; sample += 1) {
    const features = trainX[sample];
    for (let left = 0; left < dimensions; left += 1) {
      vector[left] += features[left] * trainY[sample];
      for (let right = 0; right < dimensions; right += 1) {
        matrix[left][right] += features[left] * features[right];
      }
    }
  }
  for (let index = 1; index < dimensions; index += 1) matrix[index][index] += lambda;
  return solveLinearSystem(matrix, vector);
}

function regressionMetrics(actual, predicted) {
  const count = actual.length;
  const actualMean = mean(actual);
  let absoluteError = 0;
  let squaredError = 0;
  let totalSquares = 0;
  for (let index = 0; index < count; index += 1) {
    const error = actual[index] - predicted[index];
    absoluteError += Math.abs(error);
    squaredError += error * error;
    totalSquares += (actual[index] - actualMean) ** 2;
  }
  return {
    mae: absoluteError / count,
    rmse: Math.sqrt(squaredError / count),
    r2: totalSquares < 1e-12 ? null : 1 - squaredError / totalSquares,
  };
}

function splitWarnings(method, count) {
  const warnings = [];
  if (count < 100) warnings.push("Small dataset: treat holdout metrics as exploratory.");
  if (method === "chronological") warnings.push("Chronological split assumes rows are already in the correct time/order sequence.");
  if (method !== "chronological") warnings.push("Random split assumes independent rows; do not use it for time series, repeated entities, or grouped data.");
  warnings.push("Repeatedly changing features after inspecting this holdout can overfit the holdout.");
  return warnings;
}

export function runRegression(dataset, options) {
  const common = validateCommon(dataset, options, true);
  const examples = dataset.rows.flatMap((row, rowIndex) => {
    const target = parseNumeric(row[common.targetIndex]);
    return target === null ? [] : [{ row, rowIndex, target }];
  });
  if (examples.length < ML_LIMITS.minRows) throw new Error("At least " + ML_LIMITS.minRows + " usable target rows are required.");

  const split = splitExamples(examples, options.splitMethod ?? "chronological", common.testFraction, common.seed);
  if (split.train.length < ML_LIMITS.minTrainRows || split.test.length < ML_LIMITS.minTestRows) {
    throw new Error("The split must contain at least 10 training rows and 5 test rows.");
  }

  const preprocessing = fitPreprocessor(split.train, common.featureIndices, common.featureNames);
  const trainX = split.train.map(preprocessing.transform);
  const testX = split.test.map(preprocessing.transform);
  const trainY = split.train.map((example) => example.target);
  const weights = fitRidge(trainX, trainY);
  const baselineValue = mean(trainY);
  const predicted = testX.map((features) => features.reduce((total, value, index) => total + value * weights[index], 0));
  const baselinePredicted = testX.map(() => baselineValue);
  const actual = split.test.map((example) => example.target);
  const metrics = regressionMetrics(actual, predicted);
  const baselineMetrics = regressionMetrics(actual, baselinePredicted);

  return {
    task: "regression",
    model: "Ridge linear regression",
    baseline: "Training-mean baseline",
    metrics,
    baselineMetrics,
    beatsBaseline: metrics.rmse < baselineMetrics.rmse - 1e-9,
    split: {
      method: split.method,
      trainCount: split.train.length,
      testCount: split.test.length,
      excludedTargetRows: dataset.rowCount - examples.length,
      trainEndRowIndex: Math.max(...split.train.map((example) => example.rowIndex)),
      testStartRowIndex: Math.min(...split.test.map((example) => example.rowIndex)),
    },
    preprocessing: preprocessing.metadata,
    predictions: split.test.slice(0, 100).map((example, index) => ({
      rowIndex: example.rowIndex,
      actual: actual[index],
      predicted: predicted[index],
      baseline: baselinePredicted[index],
    })),
    warnings: splitWarnings(split.method, examples.length),
    config: {
      targetColumn: options.targetColumn,
      featureColumns: common.featureNames,
      splitMethod: split.method,
      testFraction: common.testFraction,
      seed: common.seed,
      ridgeLambda: 0.001,
    },
  };
}

function softmax(logits) {
  const maximum = Math.max(...logits);
  const exponents = logits.map((value) => Math.exp(value - maximum));
  const total = exponents.reduce((sum, value) => sum + value, 0);
  return exponents.map((value) => value / total);
}

function fitSoftmax(trainX, trainLabels, classCount, iterations = 200, learningRate = 0.1, lambda = 0.01) {
  const dimensions = trainX[0].length;
  const weights = Array.from({ length: dimensions }, () => new Array(classCount).fill(0));
  for (let epoch = 0; epoch < iterations; epoch += 1) {
    const gradients = Array.from({ length: dimensions }, () => new Array(classCount).fill(0));
    for (let sample = 0; sample < trainX.length; sample += 1) {
      const features = trainX[sample];
      const logits = weights[0].map((_, classIndex) =>
        features.reduce((total, value, featureIndex) => total + value * weights[featureIndex][classIndex], 0),
      );
      const probabilities = softmax(logits);
      for (let classIndex = 0; classIndex < classCount; classIndex += 1) {
        const error = probabilities[classIndex] - (trainLabels[sample] === classIndex ? 1 : 0);
        for (let featureIndex = 0; featureIndex < dimensions; featureIndex += 1) {
          gradients[featureIndex][classIndex] += error * features[featureIndex];
        }
      }
    }
    for (let featureIndex = 0; featureIndex < dimensions; featureIndex += 1) {
      for (let classIndex = 0; classIndex < classCount; classIndex += 1) {
        const regularization = featureIndex === 0 ? 0 : lambda * weights[featureIndex][classIndex];
        const gradient = gradients[featureIndex][classIndex] / trainX.length + regularization;
        weights[featureIndex][classIndex] -= learningRate * gradient;
      }
    }
  }
  return weights;
}

function predictSoftmax(features, weights) {
  const logits = weights[0].map((_, classIndex) =>
    features.reduce((total, value, featureIndex) => total + value * weights[featureIndex][classIndex], 0),
  );
  return softmax(logits);
}

function classificationMetrics(actualIndices, predictedIndices, probabilities, classCount) {
  const confusion = Array.from({ length: classCount }, () => new Array(classCount).fill(0));
  let correct = 0;
  let logLoss = 0;
  let brier = 0;
  for (let index = 0; index < actualIndices.length; index += 1) {
    const actual = actualIndices[index];
    const predicted = predictedIndices[index];
    confusion[actual][predicted] += 1;
    if (actual === predicted) correct += 1;
    logLoss -= Math.log(Math.max(1e-15, probabilities[index][actual]));
    for (let classIndex = 0; classIndex < classCount; classIndex += 1) {
      const expected = classIndex === actual ? 1 : 0;
      brier += (probabilities[index][classIndex] - expected) ** 2;
    }
  }

  const recalls = [];
  const f1s = [];
  for (let classIndex = 0; classIndex < classCount; classIndex += 1) {
    const truePositive = confusion[classIndex][classIndex];
    const falseNegative = confusion[classIndex].reduce((sum, value, predicted) => sum + (predicted === classIndex ? 0 : value), 0);
    let falsePositive = 0;
    for (let actual = 0; actual < classCount; actual += 1) {
      if (actual !== classIndex) falsePositive += confusion[actual][classIndex];
    }
    const support = truePositive + falseNegative;
    if (support > 0) recalls.push(truePositive / support);
    const precision = truePositive + falsePositive === 0 ? 0 : truePositive / (truePositive + falsePositive);
    const recall = support === 0 ? 0 : truePositive / support;
    f1s.push(precision + recall === 0 ? 0 : (2 * precision * recall) / (precision + recall));
  }

  return {
    accuracy: correct / actualIndices.length,
    balancedAccuracy: recalls.length ? mean(recalls) : 0,
    macroF1: mean(f1s),
    logLoss: logLoss / actualIndices.length,
    brierScore: brier / actualIndices.length,
  };
}

export function runClassification(dataset, options) {
  const common = validateCommon(dataset, options, true);
  const examples = dataset.rows.flatMap((row, rowIndex) => {
    const target = String(row[common.targetIndex] ?? "").trim();
    return target ? [{ row, rowIndex, target }] : [];
  });
  if (examples.length < ML_LIMITS.minRows) throw new Error("At least " + ML_LIMITS.minRows + " usable target rows are required.");

  const split = splitExamples(examples, options.splitMethod ?? "chronological", common.testFraction, common.seed, (options.splitMethod ?? "chronological") === "random");
  if (split.train.length < ML_LIMITS.minTrainRows || split.test.length < ML_LIMITS.minTestRows) {
    throw new Error("The split must contain at least 10 training rows and 5 test rows.");
  }
  const classes = [...new Set(split.train.map((example) => example.target))].sort((left, right) => left.localeCompare(right));
  if (classes.length < 2) throw new Error("Classification needs at least two classes in the training set.");
  if (classes.length > ML_LIMITS.maxClasses) {
    throw new Error("ML Workbench v1 supports up to " + ML_LIMITS.maxClasses + " target classes.");
  }

  const classIndex = new Map(classes.map((label, index) => [label, index]));
  const knownTest = split.test.filter((example) => classIndex.has(example.target));
  const unseenTestClassCount = split.test.length - knownTest.length;
  if (knownTest.length < ML_LIMITS.minTestRows) {
    throw new Error("Fewer than 5 test rows have classes represented in training. Use a random stratified split or collect more examples.");
  }

  const preprocessing = fitPreprocessor(split.train, common.featureIndices, common.featureNames);
  const trainX = split.train.map(preprocessing.transform);
  const testX = knownTest.map(preprocessing.transform);
  const trainLabels = split.train.map((example) => classIndex.get(example.target));
  const weights = fitSoftmax(trainX, trainLabels, classes.length);
  const probabilities = testX.map((features) => predictSoftmax(features, weights));
  const predictedIndices = probabilities.map((values) => values.indexOf(Math.max(...values)));
  const actualIndices = knownTest.map((example) => classIndex.get(example.target));

  const counts = new Array(classes.length).fill(0);
  for (const label of trainLabels) counts[label] += 1;
  const baselineProbabilities = counts.map((count) => (count + 1) / (trainLabels.length + classes.length));
  const baselinePrediction = baselineProbabilities.indexOf(Math.max(...baselineProbabilities));
  const baselineProbRows = knownTest.map(() => baselineProbabilities);
  const baselinePredictions = knownTest.map(() => baselinePrediction);
  const metrics = classificationMetrics(actualIndices, predictedIndices, probabilities, classes.length);
  const baselineMetrics = classificationMetrics(actualIndices, baselinePredictions, baselineProbRows, classes.length);
  const confusion = Array.from({ length: classes.length }, () => new Array(classes.length).fill(0));
  for (let index = 0; index < actualIndices.length; index += 1) {
    confusion[actualIndices[index]][predictedIndices[index]] += 1;
  }

  const warnings = splitWarnings(split.method, examples.length);
  if (unseenTestClassCount > 0) warnings.push(unseenTestClassCount + " test row(s) had classes absent from training and were excluded from scoring.");
  if (classes.some((label) => counts[classIndex.get(label)] < 3)) warnings.push("At least one class has fewer than three training examples.");
  return {
    task: "classification",
    model: "Softmax logistic regression",
    baseline: "Laplace-smoothed majority-class baseline",
    classes,
    metrics,
    baselineMetrics,
    beatsBaseline: metrics.macroF1 > baselineMetrics.macroF1 + 1e-9,
    split: {
      method: split.method,
      trainCount: split.train.length,
      testCount: split.test.length,
      excludedTargetRows: dataset.rowCount - examples.length,
      trainEndRowIndex: Math.max(...split.train.map((example) => example.rowIndex)),
      testStartRowIndex: Math.min(...split.test.map((example) => example.rowIndex)),
      evaluatedTestCount: knownTest.length,
      unseenTestClassCount,
    },
    preprocessing: preprocessing.metadata,
    confusionMatrix: { labels: classes, matrix: confusion },
    predictions: knownTest.slice(0, 100).map((example, index) => ({
      rowIndex: example.rowIndex,
      actual: example.target,
      predicted: classes[predictedIndices[index]],
      probabilities: Object.fromEntries(classes.map((label, classIndexValue) => [label, probabilities[index][classIndexValue]])),
    })),
    warnings,
    config: {
      targetColumn: options.targetColumn,
      featureColumns: common.featureNames,
      splitMethod: split.method,
      testFraction: common.testFraction,
      seed: common.seed,
      iterations: 200,
      learningRate: 0.1,
      l2: 0.01,
    },
  };
}

function parseTime(value) {
  const text = String(value ?? "").trim();
  if (!text) return null;
  const numeric = parseNumeric(text);
  if (numeric !== null) return numeric;
  const timestamp = Date.parse(text);
  return Number.isFinite(timestamp) ? timestamp : null;
}

function forecastMetrics(actual, predicted, maseScale) {
  let absolute = 0;
  let squared = 0;
  for (let index = 0; index < actual.length; index += 1) {
    const error = actual[index] - predicted[index];
    absolute += Math.abs(error);
    squared += error * error;
  }
  const mae = absolute / actual.length;
  return {
    mae,
    rmse: Math.sqrt(squared / actual.length),
    mase: maseScale > 1e-12 ? mae / maseScale : null,
  };
}

export function runForecast(dataset, options) {
  if (!dataset || !Array.isArray(dataset.rows) || !Array.isArray(dataset.headers)) {
    throw new Error("Import a dataset in Data Studio before running a forecast.");
  }
  const targetIndex = dataset.headers.indexOf(options.targetColumn);
  if (targetIndex < 0) throw new Error("Choose a numeric target column.");
  if (dataset.rowCount > ML_LIMITS.maxRows) throw new Error("ML Workbench v1 supports up to " + ML_LIMITS.maxRows.toLocaleString("en-IN") + " rows.");
  const timeIndex = options.timeColumn ? dataset.headers.indexOf(options.timeColumn) : -1;
  if (options.timeColumn && timeIndex < 0) throw new Error("Choose a time column that exists in the dataset.");

  const forecastHorizon = options.forecastHorizon ?? 1;
  if (!Number.isInteger(forecastHorizon) || forecastHorizon < 1 || forecastHorizon > 10) {
    throw new Error("Forecast horizon must be a whole number from 1 to 10 observations.");
  }

  const series = [];
  let excludedTargetRows = 0;
  for (let rowIndex = 0; rowIndex < dataset.rows.length; rowIndex += 1) {
    const row = dataset.rows[rowIndex];
    const value = parseNumeric(row[targetIndex]);
    if (value === null) {
      excludedTargetRows += 1;
      continue;
    }
    const time = timeIndex >= 0 ? parseTime(row[timeIndex]) : rowIndex;
    if (time === null) throw new Error("The selected time column contains a missing or unrecognized value.");
    if (series.length && time < series[series.length - 1].time) {
      throw new Error("The selected time column is not in ascending order. Sort the CSV by time and import it again.");
    }
    series.push({ rowIndex, value, time });
  }
  if (series.length < ML_LIMITS.minRows) throw new Error("At least " + ML_LIMITS.minRows + " complete numeric observations are required.");

  const testFraction = Math.max(0.1, Math.min(0.4, options.testFraction ?? 0.2));
  const splitAt = Math.floor(series.length * (1 - testFraction));
  if (splitAt < ML_LIMITS.minTrainRows || series.length - splitAt < ML_LIMITS.minTestRows) {
    throw new Error("Forecasting needs at least 10 training observations and 5 test observations.");
  }

  const training = series.slice(0, splitAt).map((item) => item.value);
  const scale = mean(training.slice(1).map((value, index) => Math.abs(value - training[index])));
  const predictions = [];
  let originCount = 0;

  // Origins advance by a full horizon. Actual values inside a forecast window
  // are not added to history until the next origin, preventing within-window leakage.
  for (let offset = 0; offset < series.length - splitAt; offset += forecastHorizon) {
    const originIndex = splitAt + offset;
    const history = series.slice(0, originIndex).map((item) => item.value);
    if (!history.length) continue;
    const last = history[history.length - 1];
    const movingAverage = mean(history.slice(-5));
    const driftPerStep = history.length > 1
      ? (last - history[0]) / (history.length - 1)
      : 0;
    const originRowIndex = series[originIndex - 1].rowIndex;
    originCount += 1;

    for (let horizon = 1; horizon <= forecastHorizon; horizon += 1) {
      const targetPosition = originIndex + horizon - 1;
      if (targetPosition >= series.length) break;
      const target = series[targetPosition];
      predictions.push({
        rowIndex: target.rowIndex,
        originRowIndex,
        historyEndRowIndex: originRowIndex,
        horizon,
        actual: target.value,
        naive: last,
        movingAverage,
        drift: last + driftPerStep * horizon,
      });
    }
  }

  if (!predictions.length) throw new Error("The selected holdout does not contain a complete forecast window.");

  const actual = predictions.map((item) => item.actual);
  const horizonValues = [...new Set(predictions.map((item) => item.horizon))].sort((left, right) => left - right);
  const methodDefinitions = [
    { name: "Naive (last value)", key: "naive" },
    { name: "Moving average (last 5)", key: "movingAverage" },
    { name: "Drift (linear trend)", key: "drift" },
  ];

  // Phase 11: form descriptive historical residual ranges using only forecasts
  // whose outcomes were already inside the initial training period. Calibration
  // origins advance one row; their scores are time-dependent, so this is not
  // exchangeable split conformal prediction and carries no formal coverage guarantee.
  const nominalIntervalCoverage = 0.9;
  const minimumCalibrationSamples = 20;
  const tailProbability = (1 - nominalIntervalCoverage) / 2;
  const calibrationResiduals = new Map();

  for (const definition of methodDefinitions) {
    const byHorizon = new Map();
    for (const horizon of horizonValues) {
      const residuals = [];
      for (let originIndex = ML_LIMITS.minTrainRows; originIndex + horizon <= splitAt; originIndex += 1) {
        const history = series.slice(0, originIndex).map((item) => item.value);
        if (!history.length) continue;
        const last = history[history.length - 1];
        const movingAverage = mean(history.slice(-5));
        const driftPerStep = history.length > 1
          ? (last - history[0]) / (history.length - 1)
          : 0;
        const prediction = definition.key === "naive"
          ? last
          : definition.key === "movingAverage"
            ? movingAverage
            : last + driftPerStep * horizon;
        const target = series[originIndex + horizon - 1];
        residuals.push(target.value - prediction);
      }
      byHorizon.set(horizon, residuals);
    }
    calibrationResiduals.set(definition.key, byHorizon);
  }

  function empiricalQuantile(values, probability) {
    if (!values.length) return null;
    const sorted = [...values].sort((left, right) => left - right);
    const position = (sorted.length - 1) * probability;
    const lowerIndex = Math.floor(position);
    const upperIndex = Math.ceil(position);
    if (lowerIndex === upperIndex) return sorted[lowerIndex];
    const weight = position - lowerIndex;
    return sorted[lowerIndex] * (1 - weight) + sorted[upperIndex] * weight;
  }

  function intervalScore(lower, upper, value, alpha) {
    const width = upper - lower;
    if (value < lower) return width + (2 / alpha) * (lower - value);
    if (value > upper) return width + (2 / alpha) * (value - upper);
    return width;
  }

  const methods = methodDefinitions.map((definition) => {
    const values = predictions.map((item) => item[definition.key]);
    const methodCalibration = calibrationResiduals.get(definition.key);
    const intervalPredictions = [];
    const intervalMetrics = horizonValues.map((horizon) => {
      const residuals = methodCalibration.get(horizon) ?? [];
      const evaluationRows = predictions.filter((item) => item.horizon === horizon);
      if (residuals.length < minimumCalibrationSamples) {
        return {
          horizon,
          calibrationCount: residuals.length,
          forecastCount: evaluationRows.length,
          intervalCount: 0,
          coveredCount: null,
          empiricalCoverage: null,
          averageWidth: null,
          averageIntervalScore: null,
          status: "insufficient-calibration",
        };
      }

      const lowerResidual = empiricalQuantile(residuals, tailProbability);
      const upperResidual = empiricalQuantile(residuals, 1 - tailProbability);
      const rows = evaluationRows.map((item) => {
        const point = item[definition.key];
        const lower = point + lowerResidual;
        const upper = point + upperResidual;
        const covered = item.actual >= lower && item.actual <= upper;
        const width = upper - lower;
        const score = intervalScore(lower, upper, item.actual, 1 - nominalIntervalCoverage);
        const interval = {
          rowIndex: item.rowIndex,
          originRowIndex: item.originRowIndex,
          horizon: item.horizon,
          actual: item.actual,
          lower,
          upper,
          covered,
          width,
          intervalScore: score,
          calibrationCount: residuals.length,
        };
        intervalPredictions.push(interval);
        return interval;
      });
      const coveredCount = rows.filter((item) => item.covered).length;
      return {
        horizon,
        calibrationCount: residuals.length,
        forecastCount: evaluationRows.length,
        intervalCount: rows.length,
        coveredCount,
        empiricalCoverage: rows.length ? coveredCount / rows.length : null,
        averageWidth: rows.length ? mean(rows.map((item) => item.width)) : null,
        averageIntervalScore: rows.length ? mean(rows.map((item) => item.intervalScore)) : null,
        status: "available",
      };
    });

    return {
      name: definition.name,
      metrics: forecastMetrics(actual, values, scale),
      horizonMetrics: horizonValues.map((horizon) => {
        const window = predictions.filter((item) => item.horizon === horizon);
        const windowActual = window.map((item) => item.actual);
        const windowValues = window.map((item) => item[definition.key]);
        return {
          horizon,
          forecastCount: window.length,
          metrics: forecastMetrics(windowActual, windowValues, scale),
        };
      }),
      predictions,
      intervalMetrics,
      intervalPredictions,
    };
  });
  const bestByMae = [...methods].sort((left, right) => left.metrics.mae - right.metrics.mae)[0].name;
  const bestByMaeByHorizon = horizonValues.map((horizon) => {
    const ranked = methods
      .map((method) => ({
        method: method.name,
        metric: method.horizonMetrics.find((item) => item.horizon === horizon),
      }))
      .filter((item) => item.metric !== undefined)
      .sort((left, right) => left.metric.metrics.mae - right.metric.metrics.mae);
    return {
      horizon,
      method: ranked[0].method,
      mae: ranked[0].metric.metrics.mae,
      forecastCount: ranked[0].metric.forecastCount,
    };
  });

  const testCount = series.length - splitAt;
  const remainder = testCount % forecastHorizon;
  const warnings = [
    "Fixed-horizon rolling-origin backtest: all forecasts from an origin use the same history; actual values inside that forecast window are not fed back until the next origin.",
    "Origins advance by the selected horizon. The test period is evaluated in non-overlapping windows, with actual observations from each completed window available to the next origin.",
    "Horizon-specific metrics use only origins where that forecast step had an observed target. These errors are related across time and are not independent samples.",
  ];
  if (originCount < 3) {
    warnings.push("Only " + originCount + " forecast origin(s) were available. Horizon-specific error estimates are unstable; collect a longer test period before comparing methods confidently.");
  }
  if (remainder > 0) {
    warnings.push("The final forecast window is partial (" + remainder + " of " + forecastHorizon + " steps). Its available horizons have fewer origins.");
  }
  if (series.length < 100) warnings.push("Small dataset: treat forecast metrics as exploratory.");
  if (timeIndex < 0) warnings.push("No time column was selected; the CSV row order is assumed to be chronological.");
  if (forecastHorizon > 1) {
    warnings.push("This multi-step evaluation does not update predictions with actual values inside a window. Errors can grow with horizon; use the per-horizon metrics rather than the pooled score alone.");
  }
  warnings.push("Historical residual ranges target 90% empirical coverage using training-only rolling-origin residuals. Time dependence means these are descriptive intervals, not conformal intervals or a formal coverage guarantee.");
  const insufficientIntervalHorizons = horizonValues.filter((horizon) =>
    methodDefinitions.some((definition) =>
      (calibrationResiduals.get(definition.key)?.get(horizon)?.length ?? 0) < minimumCalibrationSamples
    )
  );
  if (insufficientIntervalHorizons.length) {
    warnings.push("At least one method has no 90% historical residual interval for horizon(s) " + insufficientIntervalHorizons.join(", ") + " because it has fewer than " + minimumCalibrationSamples + " training-only calibration residuals.");
  }
  if (predictions.length < 20) {
    warnings.push("Empirical interval coverage is based on fewer than 20 holdout forecast(s); treat the observed coverage frequency as highly uncertain.");
  }

  return {
    task: "forecast",
    methods,
    bestByMae,
    bestByMaeByHorizon,
    forecastHorizon,
    nominalIntervalCoverage,
    minimumIntervalCalibrationSamples: minimumCalibrationSamples,
    intervalCalibrationMethod: "training-only rolling-origin empirical residual quantiles",
    originCount,
    split: {
      method: "rolling-origin-fixed-horizon",
      trainCount: splitAt,
      testCount: predictions.length,
      excludedTargetRows,
      trainEndRowIndex: series[splitAt - 1].rowIndex,
      testStartRowIndex: series[splitAt].rowIndex,
    },
    warnings,
    config: {
      targetColumn: options.targetColumn,
      timeColumn: options.timeColumn ?? null,
      testFraction,
      evaluation: "fixed-horizon rolling-origin",
      forecastHorizon,
      originStepSize: forecastHorizon,
      origins: originCount,
      windowOverlap: false,
      movingAverageWindow: 5,
    },
  };
}
export function runMlTask(dataset, options) {
  if (!dataset || !Array.isArray(dataset.rows) || !Array.isArray(dataset.headers)) throw new Error("Import a dataset in Data Studio before running a model.");
  if (!options || !options.mode) throw new Error("Choose a model task.");
  if (options.mode === "regression") return runRegression(dataset, options);
  if (options.mode === "classification") return runClassification(dataset, options);
  if (options.mode === "forecast") return runForecast(dataset, options);
  throw new Error("The selected model task is not supported.");
}
