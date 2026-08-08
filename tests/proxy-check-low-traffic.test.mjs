import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const root = new URL("../", import.meta.url);

async function source(path) {
  return readFile(new URL(path, root), "utf8");
}

test("keeps proxy exit probes small while preserving direct diagnostics", async () => {
  const [checkRoute, agentRoute, agent] = await Promise.all([
    source("app/api/proxy-check/route.ts"),
    source("app/api/proxy-check-agent/route.ts"),
    source("public/vps-agent.sh"),
  ]);

  assert.match(checkRoute, /const PROXY_SUCCESS_REUSE_MS = 30 \* 1000/);
  assert.match(
    checkRoute,
    /gte\(proxyCheckJobs\.completedAt, successCutoff\)/,
  );
  assert.match(checkRoute, /eq\(proxyCheckJobs\.status, "succeeded"\)/);

  assert.match(
    checkRoute,
    /const jobId = searchParams\.get\("jobId"\) \?\? ""/,
  );
  assert.match(
    checkRoute,
    /eq\(proxyCheckJobs\.ownerId, user\.id\),\s+eq\(proxyCheckJobs\.id, jobId\)/,
  );

  const publicJob = checkRoute.slice(
    checkRoute.indexOf("function publicJob"),
    checkRoute.indexOf("async function expireStaleJobs"),
  );
  assert.doesNotMatch(
    publicJob,
    /\b(?:host|port|username|password|proxy)\s*:/,
  );

  assert.match(
    agentRoute,
    /maxResponseBytes: job\.mode === "proxy" \? 8 \* 1024 : 65_536/,
  );
  assert.match(
    agentRoute,
    /job\.mode === "proxy"\s+\? await lookupIpIntelligence\(ip, fallback, \{ profile: "light" \}\)/,
  );
  assert.match(
    agentRoute,
    /job\.mode === "proxy"\s+\? baseResult\s+: withGoogleProbe\(baseResult, input\?\.probes\)/,
  );

  const probeBlock = agent.slice(
    agent.indexOf("# 顺便领取至多一个 IP 检测任务"),
    agent.indexOf("# 领取至多一个 DataImpulse 十国出口体检"),
  );
  assert.match(probeBlock, /printf 'max-filesize = %s\\n' "\$max_response_bytes"/);
  assert.equal((probeBlock.match(/generate_204/g) ?? []).length, 1);
  assert.match(
    probeBlock,
    /if \[ "\$job_mode" = "direct" \]; then[\s\S]*https:\/\/www\.google\.com\/generate_204[\s\S]*fi/,
  );
  assert.match(
    probeBlock,
    /if mode == "direct":\s+payload\["probes"\] = \{/,
  );
});

test("residential cards never start or restore a probe until the user taps the probe button", async () => {
  const probe = await source("app/residential-exit-probe.tsx");
  const startBlock = probe.slice(
    probe.indexOf("const startProbe = useCallback"),
    probe.indexOf("const result ="),
  );

  assert.doesNotMatch(probe, /\/api\/proxy-check\?target=/);
  assert.match(startBlock, /fetch\("\/api\/proxy-check", \{/);
  assert.match(startBlock, /method: "POST"/);
  assert.match(startBlock, /body: JSON\.stringify\(\{ target: providerId, mode: "proxy" \}\)/);
  assert.match(probe, /if \(result && !running\)/);
  assert.match(probe, /void startProbe\(\)/);
  assert.match(probe, /tianxia-residential-probe-request/);
  assert.match(probe, /detail\?\.providerId !== providerId/);
  assert.match(
    probe,
    /if \(!activeJobId\) return;[\s\S]*\/api\/proxy-check\?jobId=/,
  );
});
