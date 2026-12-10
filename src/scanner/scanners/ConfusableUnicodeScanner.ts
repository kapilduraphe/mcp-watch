// ConfusableUnicodeScanner.ts
import * as fs from "fs";
import * as path from "path";
import { AbstractScanner } from "../BaseScanner";
import { Vulnerability } from "../../types/Vulnerability";
import { MCPScanner } from "../McpScanner";

/**
 * Detects confusable / invisible Unicode that can disguise tool names,
 * descriptions and instructions from a human reviewer while the model
 * still reads the underlying text (issue #4).
 *
 * Two narrow, low-noise checks:
 *  1. Invisible or bidirectional control characters (zero-width spaces,
 *     bidi overrides/isolates, word joiner, BOM inside a line).
 *  2. Mixed-script tokens: a single word containing both Latin letters
 *     and Cyrillic/Greek lookalikes (e.g. "pаypal" with a Cyrillic а),
 *     which is how homoglyph spoofing of tool/server names works.
 * Pure non-Latin text (a Russian or Greek sentence) is not flagged.
 */
export class ConfusableUnicodeScanner extends AbstractScanner {
  // U+200B-200F zero-width/BOM marks, U+202A-202E bidi embeddings/overrides,
  // U+2060 word joiner, U+2066-2069 bidi isolates, U+FEFF BOM/ZWNBSP.
  private static readonly INVISIBLE =
    /[\u200b-\u200f\u202a-\u202e\u2060\u2066-\u2069\ufeff]/;
  private static readonly LATIN = /[A-Za-z]/;
  // Cyrillic and Greek blocks: the usual source of Latin lookalikes.
  private static readonly LOOKALIKE_SCRIPT = /[\u0370-\u03ff\u0400-\u04ff]/;

  async scan(projectPath: string): Promise<Vulnerability[]> {
    console.log("🔤 Scanning for confusable Unicode characters...");

    const vulnerabilities: Vulnerability[] = [];
    const files = MCPScanner.getAllFiles(projectPath, [
      ".ts",
      ".js",
      ".py",
      ".json",
      ".md",
    ]);

    for (const file of files) {
      const content = fs.readFileSync(file, "utf8");
      const lines = content.split("\n");

      lines.forEach((line, index) => {
        if (ConfusableUnicodeScanner.INVISIBLE.test(line)) {
          vulnerabilities.push({
            id: "CONFUSABLE_UNICODE_INVISIBLE",
            severity: "medium",
            category: "steganographic-attack",
            message:
              "Invisible or bidirectional Unicode control characters - can hide or reorder instructions shown to reviewers",
            file: path.relative(projectPath, file),
            line: index + 1,
            evidence: ConfusableUnicodeScanner.describe(line),
            source: "Unicode TR39 confusable detection",
          });
        }

        const mixed = ConfusableUnicodeScanner.mixedScriptToken(line);
        if (mixed) {
          vulnerabilities.push({
            id: "CONFUSABLE_UNICODE_HOMOGLYPH",
            severity: "medium",
            category: "steganographic-attack",
            message:
              "Mixed Latin and Cyrillic/Greek lookalike characters in one token - possible homoglyph spoofing of a tool or server name",
            file: path.relative(projectPath, file),
            line: index + 1,
            evidence: ConfusableUnicodeScanner.describe(mixed),
            source: "Unicode TR39 confusable detection",
          });
        }
      });
    }

    return vulnerabilities;
  }

  /** First token mixing Latin with Cyrillic/Greek letters, if any. */
  private static mixedScriptToken(line: string): string | null {
    for (const token of line.split(/[^\p{L}\p{N}_-]+/u)) {
      if (
        token.length > 1 &&
        ConfusableUnicodeScanner.LATIN.test(token) &&
        ConfusableUnicodeScanner.LOOKALIKE_SCRIPT.test(token)
      ) {
        return token;
      }
    }
    return null;
  }

  /** Evidence with non-ASCII code points spelled out, so they stay visible. */
  private static describe(text: string): string {
    return [...text.trim().substring(0, 150)]
      .map((ch) =>
        ch.codePointAt(0)! > 0x7f
          ? `\\u{${ch.codePointAt(0)!.toString(16)}}`
          : ch
      )
      .join("");
  }
}
