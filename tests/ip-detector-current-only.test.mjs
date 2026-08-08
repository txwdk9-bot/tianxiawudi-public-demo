import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const root = new URL("../", import.meta.url);

test("currentOnly mode reduces the detector to the current browser exit", async () => {
  const widget = await readFile(
    new URL("app/ip-detector-widget.tsx", root),
    "utf8",
  );

  assert.match(widget, /currentOnly = false/);
  assert.match(widget, /currentOnly\?: boolean/);
  assert.match(widget, /currentOnly \? "检测出口 IP" : "IP 检测与报告"/);
  assert.match(widget, /currentOnly \|\| expanded/);
  assert.match(
    widget,
    /\{!currentOnly && \(\s*<div className="ip-target-tabs"/,
  );
  assert.match(widget, /\{currentOnly \? \(\s*<div className="ip-current-controls is-current-only">/);
  assert.match(widget, /检测当前出口 IP/);
  assert.match(
    widget,
    /currentOnly \|\| !manualIp\.trim\(\)\s*\?\s*"\/api\/ip-check"/,
  );
  assert.match(
    widget,
    /`\/api\/ip-check\?ip=\$\{encodeURIComponent\(manualIp\.trim\(\)\)\}`/,
  );
});

test("currentOnly mode retains reports and background job polling", async () => {
  const widget = await readFile(
    new URL("app/ip-detector-widget.tsx", root),
    "utf8",
  );

  assert.match(widget, /\/api\/proxy-check\?scope=recent/);
  assert.match(widget, /activeBackgroundJobs\.length > 0/);
  assert.match(widget, /document\.visibilityState === "visible"/);
  assert.match(widget, /<IpReportDeck key=\{result\.checkedAt\} result=\{result\} \/>/);
  assert.match(widget, /currentOnly\s*\?\s*\["current-network"\]/);
  assert.match(widget, /item\.providerId === "current-network"/);
});
