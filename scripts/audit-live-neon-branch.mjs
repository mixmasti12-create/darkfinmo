import assert from "node:assert/strict";

const targets = [
  {
    label: "validation deployment",
    url: process.env.DARKFINMO_VALIDATION_URL,
    expectedOrigin: "https://darkfinmo-react-validation.onrender.com",
  },
  {
    label: "preview deployment",
    url: process.env.DARKFINMO_PREVIEW_URL,
    expectedOrigin: "https://darkfinmo-preview.onrender.com",
  },
];

const endpointHosts = {
  auth: {
    validation: process.env.NEON_VALIDATION_AUTH_HOST,
    main: process.env.NEON_MAIN_AUTH_HOST,
  },
  dataApi: {
    validation: process.env.NEON_VALIDATION_DATA_API_HOST,
    main: process.env.NEON_MAIN_DATA_API_HOST,
  },
};

for (const [kind, hosts] of Object.entries(endpointHosts)) {
  for (const [label, value] of Object.entries(hosts)) {
    assert.ok(value && /^[a-z0-9.-]+$/i.test(value), "Missing or invalid expected Neon " + kind + " host for " + label + ".");
  }
}

async function fetchText(url, label) {
  let lastError;
  for (let attempt = 1; attempt <= 4; attempt += 1) {
    try {
      const response = await fetch(url, {
        headers: {
          "cache-control": "no-cache, no-store",
          pragma: "no-cache",
          "user-agent": "DarkFinMo-Live-Auth-Branch-Audit/1.0",
        },
        signal: AbortSignal.timeout(30_000),
      });
      if (!response.ok) {
        throw new Error(label + " returned HTTP " + response.status + ".");
      }
      return await response.text();
    } catch (error) {
      lastError = error;
      if (attempt < 4) {
        await new Promise((resolve) => setTimeout(resolve, attempt * 2500));
      }
    }
  }
  throw lastError instanceof Error ? lastError : new Error(label + " could not be fetched.");
}

function scriptAssets(html, origin) {
  const found = new Set();
  const pattern = /(?:src|href)=["']([^"']+\.m?js(?:\?[^"']*)?)["']/gi;
  for (const match of html.matchAll(pattern)) {
    try {
      found.add(new URL(match[1], origin).toString());
    } catch {
      // Ignore malformed asset references; a usable entry bundle must still be found.
    }
  }
  return [...found];
}

async function inspectTarget(target) {
  assert.ok(target.url, "Missing URL for " + target.label + ".");
  const entry = new URL(target.url);
  assert.equal(entry.origin, target.expectedOrigin, target.label + " host does not match its declared service.");

  const html = await fetchText(entry.toString(), target.label + " homepage");
  const assets = scriptAssets(html, entry);
  assert.ok(assets.length > 0, target.label + " returned no JavaScript bundle references.");

  const bundles = await Promise.all(
    assets.map((asset) => fetchText(asset, target.label + " JavaScript asset")),
  );
  const combined = bundles.join("\n");
  const matchBranch = (kind) => Object.entries(endpointHosts[kind])
    .filter(([, hostname]) => combined.includes(hostname))
    .map(([branch]) => branch);
  const authMatches = matchBranch("auth");
  const dataMatches = matchBranch("dataApi");

  assert.equal(
    authMatches.length,
    1,
    target.label + " must contain exactly one known Neon Auth branch host; observed " + authMatches.length + ".",
  );
  assert.equal(
    dataMatches.length,
    1,
    target.label + " must contain exactly one known Neon Data API branch host; observed " + dataMatches.length + ".",
  );
  assert.equal(
    authMatches[0],
    dataMatches[0],
    target.label + " has Auth and Data API configured for different Neon branches.",
  );

  const branch = authMatches[0];
  console.log(target.label + ": Neon " + branch + " branch");
  return { label: target.label, branch, assetCount: assets.length };
}

const results = [];
for (const target of targets) {
  results.push(await inspectTarget(target));
}

const validationService = results.find((result) => result.label === "validation deployment");
const preview = results.find((result) => result.label === "preview deployment");

if (validationService.branch === "main") {
  console.log("NOTICE: The service named validation currently points at the default Neon main branch; do not use it for write tests.");
} else {
  console.log("Validation-service mapping: Neon " + validationService.branch + " branch.");
}

assert.equal(
  preview.branch,
  "validation",
  "The DarkFinMo preview deployment must point to the isolated Neon validation branch before real write tests.",
);
console.log("Preview mapping: Neon validation branch; safe target for isolated write testing.");
console.log("No credentials, tokens, user identities, or endpoint URLs were printed.");
