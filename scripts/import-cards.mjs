import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const [source, cardBack] = process.argv.slice(2);
if (!source) throw new Error("Pass the supplied pmoncards directory.");
const root = resolve(fileURLToPath(new URL("..", import.meta.url)));
const manifest = JSON.parse((await readFile(join(source, "manifest.json"), "utf8")).replace(/^\uFEFF/, ""));
const variations = new Set([null, "goldStar", "light", "dark", "ex"]);
const folder = join(root, "public", "cards");
const templates = manifest.files.filter((entry) =>
  entry.base_set === "swordAndShield" && entry.supertype === "pokemon" &&
  entry.rarity === null && variations.has(entry.variation)
).sort((a, b) => a.archive_path.localeCompare(b.archive_path, "en"));

if (templates.length !== 176) throw new Error("Expected exactly 176 Pokémon templates.");
await mkdir(folder, { recursive: true });
await mkdir(join(root, "lib"), { recursive: true });

const catalog = await Promise.all(templates.map(async (entry) => {
  const { archive_path: path, sha256: id, type, subtype, variation, width, height } = entry;
  if (!/^assets\/cards\/[\w/]+\.png$/.test(path) || !/^[a-f\d]{64}$/.test(id)) {
    throw new Error("Invalid card manifest entry.");
  }
  const png = await readFile(join(source, path));
  if (createHash("sha256").update(png).digest("hex") !== id) throw new Error("Checksum mismatch for " + path);
  await writeFile(join(folder, id + ".png"), png);
  return { id, type, subtype, variation, width, height };
}));

if (new Set(catalog.map(({ id }) => id)).size !== 176) throw new Error("Duplicate template IDs.");
await writeFile(join(root, "lib", "catalog.json"), JSON.stringify(catalog, null, 2) + "\n");
if (cardBack) {
  const expected = "47b29604b63ce97ded5373d545cf8c3a5cf03f37445ed2c3bd0a88f550a7899b";
  const png = await readFile(cardBack);
  if (createHash("sha256").update(png).digest("hex") !== expected) throw new Error("Card-back checksum mismatch.");
  await writeFile(join(folder, expected + ".png"), png);
}
console.log("Imported and verified " + catalog.length + " original templates" + (cardBack ? " and the supplied card back." : "."));
