// Builds site/data/world.json: Natural Earth 1:110m countries (world-atlas, public domain)
// with German country names (i18n-iso-countries). Run once, the output is committed:
//
//   npm i --no-save world-atlas@2 i18n-iso-countries@7 && node tools/build-world.mjs
import { createRequire } from "node:module";
import { writeFileSync } from "node:fs";

const require = createRequire(import.meta.url);
const world = require("world-atlas/countries-110m.json");
const iso = require("i18n-iso-countries");
iso.registerLocale(require("i18n-iso-countries/langs/de.json"));

// Areas without an ISO numeric code in world-atlas (id undefined), by their English name.
const EXTRA = { Kosovo: "Kosovo", "N. Cyprus": "Nordzypern", Somaliland: "Somaliland" };

let missing = [];
for (const g of world.objects.countries.geometries) {
  const a2 = g.id && iso.numericToAlpha2(g.id);
  const de = (a2 && iso.getName(a2, "de", { select: "alias" })) || EXTRA[g.properties.name];
  if (!de) missing.push(g.properties.name);
  g.properties = { name: de || g.properties.name };
  delete g.id;
}
if (missing.length) console.warn("No German name for:", missing.join(", "));
writeFileSync(new URL("../site/data/world.json", import.meta.url), JSON.stringify(world));
console.log("site/data/world.json written,", world.objects.countries.geometries.length, "countries");
