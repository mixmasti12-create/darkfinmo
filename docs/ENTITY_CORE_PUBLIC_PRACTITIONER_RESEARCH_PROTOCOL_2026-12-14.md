# Entity Core — Public Practitioner Research and Safe Benchmarking Protocol

**Date:** 14 December 2026  
**Applies to:** Existing DarkFinMo website and Entity Core only  
**Status:** Supporting protocol for the existing P1/P2/P3/P5/P6 execution plan  
**Owner:** Entity Core governance; Commander coordinates; Risk Auditor reviews material proposals

## Purpose

Use publicly available engineering experience, vendor documentation, research papers, tutorials and open-source projects to identify techniques that make DarkFinMo's existing six employees more useful, reliable and economical. Convert applicable lessons into independently implemented, tested capabilities inside the existing DarkFinMo architecture.

This is lawful public-source competitive intelligence and engineering benchmarking. It is not a programme to obtain another service's private internals or reproduce its protected implementation.

## 1. Permitted research sources

Prioritise sources in this order:

1. **Primary and authoritative sources:** official API/product documentation, terms, privacy/data-use terms, pricing and quota pages, release notes, open standards, published papers, official repositories and licence texts.
2. **Practitioner evidence:** public engineering post-mortems, conference talks, public YouTube tutorials, named developer write-ups and reproducible demonstrations with clear authorship and dates.
3. **Community evidence:** public issue discussions, forums and Reddit threads. Treat these as hypotheses or user-experience reports, not verified product guarantees.
4. **Independent comparisons:** reproducible tests with disclosed task sets, model/provider versions, dates, hardware and evaluation criteria.

For every material claim, record its original source, author/publisher, publication date (when known), date checked, whether it is first-hand or secondary, and what the source actually establishes. Distinguish an anecdote, a vendor claim, a benchmark result and an independently reproduced result.

## 2. Prohibited collection and access methods

Do not:

- access private repositories, private endpoints, non-public prompts, model weights, source code, accounts or documentation without explicit authorisation;
- reverse engineer protected binaries, proprietary protocols or service internals, intercept private traffic, extract hidden endpoints or attempt to reconstruct a proprietary model;
- bypass authentication, paywalls, CAPTCHAs, robots restrictions, rate limits, subscription gates or other technical/access controls;
- automate consumer ChatGPT, Gemini, Claude or other website sessions as a hidden API; reuse cookies, browser profiles, account sessions or another person's credentials;
- create accounts, rotate identities, proxy requests or distribute traffic to evade free-tier, fair-use or rate limits;
- download or execute untrusted code, model artifacts, browser extensions or scripts without provenance and security review;
- scrape or retain material contrary to the source's terms, privacy requirements or applicable rights.

Use official, authorised interfaces where an API is genuinely needed. If no permitted free access path exists, record the gap and continue with public documentation, openly licensed material or local experiments. Do not invent a workaround.

## 3. Open-source and intellectual-property handling

A publicly visible repository is not automatically approved for reuse. Before considering any code:

- identify the exact repository revision and applicable licence;
- check licence compatibility, attribution, notice and redistribution obligations;
- review dependencies and security posture;
- prefer independently implementing the general engineering idea rather than copying source code;
- do not copy proprietary prompts, branding, text, screenshots, distinctive interfaces or protected assets;
- keep source attribution and any required notices with the proposed change.

No source code is imported into DarkFinMo merely because it appears in a tutorial or public repository.

## 4. Privacy and data handling

Research and comparisons must use public or synthetic test inputs. Do not send DarkFinMo secrets, credentials, tokens, private source code, private memory, personal data, account data or owner-specific financial records to external providers for benchmarking.

Do not add API keys or secrets to commits, logs, test fixtures, public PRs or research notes. Do not request new credentials merely to complete a comparison. Any future provider integration must pass its official terms, data-use, retention, region, authentication and quota review before use.

## 5. Free-tier and provider verification

Free-tier limits, model availability, pricing, data handling and geographic conditions change. A previous blog post, YouTube video, old plan page or one successful request is not proof of current free availability.

Before recommending a provider or model, record:

- official documentation and terms URL;
- model/API identifier and version;
- date checked and relevant region;
- quota, request/token limits, concurrency and reset rules;
- whether a payment method or user-supplied key is required;
- how submitted data may be retained or used;
- licence and commercial-use conditions where relevant;
- timeout, availability, fallback and deletion behavior.

Revalidate these facts immediately before integration. Free access must not silently become paid access. Do not enable billing, paid fallback, paid hosting or a paid trial. If the provider's conditions are unclear, do not integrate it.

Candidate names such as Tavily, Exa, SearXNG, Brave Search, SerpApi, Gemini and Ollama are research leads only—not approved dependencies or guarantees of current free access. Audit DarkFinMo's existing search and local-model paths before adding another provider.

## 6. Benchmark method

Compare techniques on the same bounded task set and preserve the task/profile identity. Use deterministic tests for deterministic work and compare models only through authorised access.

Measure, where applicable:

- task completion against explicit acceptance criteria;
- factual/evidence fidelity and citation correctness;
- structured-output/tool-call validity;
- permission adherence and refusal behavior;
- recovery, cancellation, duplicate prevention and handoff integrity;
- latency, tokens/requests, bytes and measurable resource use;
- marginal cost and actual free-tier consumption;
- privacy, retention, licensing and operational maintenance.

Separate synthetic-control-flow results from live public-source tests and real owner-operated acceptance. Never use a synthetic score to claim factual accuracy, model quality on financial outcomes or production acceptance. Report sample size, run date, model/provider version, hardware, failures and uncertainty. Avoid cherry-picking a provider or task where evidence is insufficient.

## 7. DarkFinMo role-specific research questions

| Existing employee | Research focus | Required output |
|---|---|---|
| Commander | When direct execution, sequential delegation or true parallel work is best; structured handoffs and bounded fan-out | Routing rules and measured orchestration trade-offs |
| Data Scout | Public-source discovery, primary-source preference, page capture, provenance, source diversity and fallback | Source-quality and retrieval experiments |
| Quant Strategist | Deterministic computation versus model-assisted analysis, reproducible scenarios and uncertainty | Calculation fixtures and task-scoped benchmark cases |
| Risk Auditor | Independent verification, least privilege, evidence lineage, provenance, policy and failure detection | Negative-path checks and reviewer acceptance criteria |
| UX Intelligence | Useful chat answers, source/citation presentation, progress, accessibility and information density | Transcript-level usability tests |
| Evolution Agent | Post-mortems, evaluation datasets, baseline comparisons and controlled proposals | Evidence-linked improvement proposals; no self-approval |

The six core employee identities and private workspaces remain permanent. This research protocol does not create additional employees. Temporary specialists remain governed by P3 and must only be created when a demonstrated capability gap justifies one.

## 8. Idea acceptance and implementation gate

Each finding is classified as one of:

- **Observed:** public claim or reported experience, not yet reproduced.
- **Verified:** corroborated by authoritative documentation or reproducible evidence.
- **Candidate:** potentially useful and compatible, awaiting a bounded experiment.
- **Accepted:** passed the stated experiment, safety/rights review and relevant regression tests.
- **Rejected/deferred:** unsafe, incompatible, uneconomic, unlicensed, unsupported or insufficiently evidenced.

Score useful candidates from 0–5 for user value, reliability, architecture fit, cost, privacy, maintainability and implementation effort. Safety, lawful access, privacy and licence compatibility are hard gates, not scores that can be averaged away.

A candidate may proceed only when it:

1. fits the existing Entity Core, Universal Agent Runtime, Business Capability Layer or Model Centre contracts;
2. preserves the separate Node Agent OS, Browser Agent OS and Entity Core identity/evidence stores;
3. has a bounded scope, least-privilege permissions, resource limits, stop conditions and failure behavior;
4. has a repeatable test and an independent verifier appropriate to risk;
5. introduces no paid dependency, hidden worker, production setting change or external side effect;
6. can be delivered through a reviewable branch/PR without duplicating an active workstream.

Do not merge, deploy or commission any new hosted worker or app recurring job through this research programme.

## 9. Research cadence and deliverable

Use the already-existing daily ChatGPT **Continue DarkFinMo** development task as the cadence. It is not a DarkFinMo-hosted job and does not make the application continuously execute. Do not create a duplicate automation or schedule inside the app.

At each daily run:

1. verify GitHub main, relevant open PR heads/checks, and production deployment evidence first;
2. re-read this protocol and the authoritative Entity Core execution plan;
3. select one research question only when it advances a dependency-ready P1/P2/P3/P5/P6 work unit;
4. use a small number of high-signal independent sources; fetch primary material for material claims;
5. capture sources, dates, confidence, limitations, licensing/terms and provider conditions;
6. produce an experiment or implementation recommendation only when it is testable and architecture-compatible;
7. avoid duplicate work already represented by an open PR; coordinate with its branch rather than creating a competing change;
8. report findings as observed, verified, candidate, accepted or rejected;
9. continue implementation work when further research would not change the next decision.

The research output is a concise, evidence-linked decision record: finding, source evidence, limitation, proposed experiment, acceptance criteria, cost/privacy/rights review and resulting decision.

## 10. Hard compatibility rules

- One existing DarkFinMo website and Entity Core command centre only.
- Preserve the six permanent employees, Universal Agent Runtime, Business Capability Layer, Model Centre and independent runtime stores.
- No new product, repository, website, agent framework or separate employee chatbots.
- No paid API, paid model, paid hosting, paid fallback, billing change or mandatory new credential.
- No always-on/hosted worker, Android background execution, hidden recurring app job or L3/L4 autonomy commissioning.
- No real-money trading, broker execution or paper-trading.
- No secret, credential, private memory, private code or sensitive owner data in research/benchmark payloads.
- Evolution remains advisory and cannot grant itself permissions, approve its own changes or alter production.
- Production deployment, migrations, external communications, high-impact financial actions and destructive operations remain subject to their existing approval gates.

This protocol supplements the existing execution plan. It does not change its priority order: P0 chat-result correctness remains first; public practitioner research informs the relevant next dependency-ready work, and P9 owner-operated verification remains last.
