import { spawn } from "node:child_process";

export class PrintProfileConfigurationError extends Error {
  constructor(message) {
    super(message);
    this.name = "PrintProfileConfigurationError";
    this.status = 501;
  }
}

export function printProfileConfiguration(print, env = process.env) {
  if (print?.colorProfile !== "cmyk") return null;
  const executable = env.GS_PATH;
  const iccProfile = env.GS_ICC_PROFILE_PATH || env.ICC_PROFILE_PATH;
  if (!executable) {
    throw new PrintProfileConfigurationError(
      "CMYK/PDF-X output is unavailable: configure GS_PATH and GS_ICC_PROFILE_PATH",
    );
  }
  if (!iccProfile) {
    throw new PrintProfileConfigurationError(
      "CMYK/PDF-X output is unavailable: configure GS_ICC_PROFILE_PATH (or ICC_PROFILE_PATH)",
    );
  }
  return { executable, iccProfile };
}

export function buildPrintProfileCommand(
  print,
  { executable, iccProfile },
  { outputFile = "-", inputFile = "-" } = {},
) {
  const args = [
    "-q",
    "-dBATCH",
    "-dNOPAUSE",
    "-dSAFER",
    "-dPDFX",
    "-dPDFSETTINGS=/prepress",
    "-sDEVICE=pdfwrite",
    "-sProcessColorModel=DeviceCMYK",
    "-sColorConversionStrategy=CMYK",
    `-sOutputICCProfile=${iccProfile}`,
  ];
  if (print?.pureBlackText) args.push("-dPreserveBlack=true");
  args.push(`-sOutputFile=${outputFile}`, inputFile);
  return { executable, args };
}

/**
 * Converts Chromium's PDF through Ghostscript without a shell or temporary files.
 * Non-CMYK requests return the original buffer unchanged.
 */
export async function applyPrintProfile(
  pdf,
  print,
  { env = process.env, timeoutMs = 30_000, maxOutputBytes = 50_000_000 } = {},
) {
  const configuration = printProfileConfiguration(print, env);
  if (!configuration) return Buffer.from(pdf);
  const { executable, args } = buildPrintProfileCommand(print, configuration);

  return new Promise((resolve, reject) => {
    const child = spawn(executable, args, { stdio: ["pipe", "pipe", "pipe"] });
    const stdout = [];
    const stderr = [];
    let outputSize = 0;
    let settled = false;
    const timer = setTimeout(() => {
      child.kill("SIGTERM");
      fail(new Error("Ghostscript PDF conversion timed out"));
    }, timeoutMs);
    timer.unref?.();

    const fail = error => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(error);
    };
    child.on("error", error => {
      error.status = 501;
      error.message = `Ghostscript PDF conversion is unavailable: ${error.message}`;
      fail(error);
    });
    child.stderr.on("data", chunk => {
      stderr.push(chunk);
    });
    child.stdout.on("data", chunk => {
      outputSize += chunk.length;
      if (outputSize > maxOutputBytes) {
        child.kill("SIGTERM");
        fail(new Error(`Ghostscript output exceeds the ${maxOutputBytes} byte limit`));
        return;
      }
      stdout.push(chunk);
    });
    child.on("close", (code, signal) => {
      if (settled) return;
      clearTimeout(timer);
      if (code !== 0) {
        const message = Buffer.concat(stderr).toString("utf8").trim();
        fail(
          new Error(
            `Ghostscript PDF conversion failed${signal ? ` (${signal})` : ""}${message ? `: ${message}` : ""}`,
          ),
        );
        return;
      }
      settled = true;
      resolve(Buffer.concat(stdout));
    });
    child.stdin.on("error", fail);
    child.stdin.end(Buffer.from(pdf));
  });
}
