import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import {
  PrintProfileConfigurationError,
  applyPrintProfile,
  buildPrintProfileCommand,
  printProfileConfiguration,
} from "../src/print-profile.mjs";
import { createRenderServer } from "../src/server.mjs";

test("CMYK configuration requires Ghostscript and an ICC output profile", () => {
  assert.equal(printProfileConfiguration({ colorProfile: "rgb" }, {}), null);
  assert.throws(
    () => printProfileConfiguration({ colorProfile: "cmyk" }, {}),
    error => error instanceof PrintProfileConfigurationError && error.status === 501,
  );
  assert.throws(() => printProfileConfiguration({ colorProfile: "cmyk" }, { GS_PATH: "/usr/bin/gs" }), /ICC/);
  assert.deepEqual(
    printProfileConfiguration(
      { colorProfile: "cmyk" },
      { GS_PATH: "/bin/gs", GS_ICC_PROFILE_PATH: "/profiles/print.icc" },
    ),
    { executable: "/bin/gs", iccProfile: "/profiles/print.icc" },
  );
});

test("Ghostscript command applies CMYK, PDF-X, and K-only black options", () => {
  const command = buildPrintProfileCommand(
    { colorProfile: "cmyk", pureBlackText: true },
    { executable: "/opt/gs", iccProfile: "/profiles/newspaper.icc" },
  );
  assert.equal(command.executable, "/opt/gs");
  assert.ok(command.args.includes("-dPDFX"));
  assert.ok(command.args.includes("-sProcessColorModel=DeviceCMYK"));
  assert.ok(command.args.includes("-sColorConversionStrategy=CMYK"));
  assert.ok(command.args.includes("-sOutputICCProfile=/profiles/newspaper.icc"));
  assert.ok(command.args.includes("-dPreserveBlack=true"));
  assert.equal(command.args.at(-2), "-sOutputFile=-");
  assert.equal(command.args.at(-1), "-");
  assert.doesNotMatch(command.args.join(" "), /[;&|`$()]/);
});

test("POST /pdf reports 501 before Chromium when CMYK requirements are absent", async () => {
  let browserCalls = 0;
  const server = createRenderServer({
    env: {},
    browser: {},
    fontFaces: [],
    launch: async () => {
      browserCalls++;
      return {};
    },
  });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  try {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/pdf`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        document: {
          width: 100,
          height: 100,
          layers: [],
          print: { unit: "mm", dpi: 300, colorProfile: "cmyk" },
        },
      }),
    });
    assert.equal(response.status, 501);
    assert.match((await response.json()).error, /GS_PATH/);
    assert.equal(browserCalls, 0);
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
});

function samplePdf() {
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 72 72] /Contents 4 0 R >>",
    "<< /Length 20 >>\nstream\n0 0 1 rg\n0 0 72 72 re f\nendstream",
  ];
  let output = "%PDF-1.4\n";
  const offsets = [0];
  for (let index = 0; index < objects.length; index++) {
    offsets.push(output.length);
    output += `${index + 1} 0 obj\n${objects[index]}\nendobj\n`;
  }
  const xref = output.length;
  output += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets.slice(1)) output += `${String(offset).padStart(10, "0")} 00000 n \n`;
  output += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(output, "latin1");
}

const gsPath = process.env.GS_PATH || (existsSync("/usr/bin/gs") ? "/usr/bin/gs" : undefined);
const iccPath = process.env.GS_ICC_PROFILE_PATH || process.env.ICC_PROFILE_PATH;
const integrationSkip =
  gsPath && iccPath && existsSync(gsPath) && existsSync(iccPath)
    ? false
    : "requires GS_PATH and a readable ICC profile";

test("Ghostscript converts a sample PDF to PDF-X when available", { skip: integrationSkip }, async () => {
  const converted = await applyPrintProfile(
    samplePdf(),
    { colorProfile: "cmyk" },
    {
      env: { GS_PATH: gsPath, ICC_PROFILE_PATH: iccPath },
      timeoutMs: 30_000,
    },
  );
  assert.ok(converted.subarray(0, 5).equals(Buffer.from("%PDF-")));
  assert.ok(converted.length > 0);
  assert.match(converted.toString("latin1"), /\/DeviceCMYK|\/Separation|\/ICCBased/);
});
