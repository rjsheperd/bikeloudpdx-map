import { Database } from "bun:sqlite";
import { readFileSync } from "fs";
import { parse as parseTOML } from "smol-toml";
import geojsonvt from "geojson-vt";
import vtpbf from "vt-pbf";

// ---------------------------------------------------------------------------
// Load TOML config
// ---------------------------------------------------------------------------

const config = parseTOML(readFileSync("demographics.toml", "utf-8"));

// ---------------------------------------------------------------------------
// Config
// ---------------------------------------------------------------------------

const CENSUS_API_KEY = process.env.CENSUS_API_KEY || "";
const PORT = parseInt(process.env.PORT || "3001", 10);
const ACS_YEAR = config.acs.year;
const ACS_BASE = `https://api.census.gov/data/${ACS_YEAR}/acs/${config.acs.dataset}`;
const STATE = config.geography.state;
const COUNTIES = config.geography.counties;

const CACHE_TTL_LAYERS = config.cache.layers_ttl_days * 24 * 60 * 60 * 1000;
const CACHE_TTL_GEOM   = config.cache.geometry_ttl_days * 24 * 60 * 60 * 1000;
const CACHE_TTL_VARS   = 90 * 24 * 60 * 60 * 1000; // 90 days for variable catalog

// ---------------------------------------------------------------------------
// Layer definitions (built from TOML)
// ---------------------------------------------------------------------------

function compileFormula(formula, varCount) {
  // formula uses v0, v1, v2, ... — compile to a function(v) => number|null
  // where v is an array of numeric values
  const params = Array.from({ length: varCount }, (_, i) => `v${i}`);
  const destructure = params.map((p, i) => `const ${p} = v[${i}];`).join(" ");
  // Division by zero → null; build a safe wrapper
  const body = `${destructure} const _r = ${formula}; return (!isFinite(_r)) ? null : _r;`;
  return new Function("v", body);
}

const LAYERS = {};
for (const [name, def] of Object.entries(config.layers)) {
  LAYERS[name] = {
    vars: def.vars,
    type: def.type || "count",
    value: compileFormula(def.formula, def.vars.length),
  };
}

// Build slug ↔ name lookup
function slugify(name) {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "");
}

const SLUG_TO_NAME = {};
const NAME_TO_SLUG = {};
for (const name of Object.keys(LAYERS)) {
  const slug = slugify(name);
  SLUG_TO_NAME[slug] = name;
  NAME_TO_SLUG[name] = slug;
}

// ---------------------------------------------------------------------------
// TIGERweb geometry config
// ---------------------------------------------------------------------------

const GEO_CONFIG = {
  counties: {
    url: "https://tigerweb.geo.census.gov/arcgis/rest/services/TIGERweb/tigerWMS_Current/MapServer/82/query",
    where: `STATE='${STATE}' AND COUNTY IN (${COUNTIES.map(c => `'${c}'`).join(",")})`,
    acsFor: `county:${COUNTIES.join(",")}`,
    acsIn: `state:${STATE}`,
    geoidCols: ["state", "county"],
  },
  tracts: {
    url: "https://tigerweb.geo.census.gov/arcgis/rest/services/TIGERweb/Tracts_Blocks/MapServer/0/query",
    where: `STATE='${STATE}' AND COUNTY IN (${COUNTIES.map(c => `'${c}'`).join(",")})`,
    // ACS tracts need per-county requests
    acsFor: "tract:*",
    acsInPerCounty: true,
    geoidCols: ["state", "county", "tract"],
  },
  "block-groups": {
    url: "https://tigerweb.geo.census.gov/arcgis/rest/services/TIGERweb/Tracts_Blocks/MapServer/1/query",
    where: `STATE='${STATE}' AND COUNTY IN (${COUNTIES.map(c => `'${c}'`).join(",")})`,
    acsFor: "block group:*",
    acsInPerCounty: true,
    geoidCols: ["state", "county", "tract", "block group"],
  },
};

// ---------------------------------------------------------------------------
// SQLite cache
// ---------------------------------------------------------------------------

const db = new Database("demographics.db");
db.run("CREATE TABLE IF NOT EXISTS cache (key TEXT PRIMARY KEY, data TEXT NOT NULL, ts INTEGER NOT NULL)");
db.run("CREATE TABLE IF NOT EXISTS geometries (key TEXT PRIMARY KEY, data TEXT NOT NULL, ts INTEGER NOT NULL)");

function getCached(table, key, ttl) {
  const row = db.query(`SELECT data, ts FROM ${table} WHERE key = ?`).get(key);
  if (!row) return null;
  if (Date.now() - row.ts > ttl) return null;
  return row.data;
}

function setCache(table, key, data) {
  db.run(`INSERT OR REPLACE INTO ${table} (key, data, ts) VALUES (?, ?, ?)`, [key, data, Date.now()]);
}

// ---------------------------------------------------------------------------
// ACS variable catalog (fetched once, cached in SQLite)
// ---------------------------------------------------------------------------

let variableCatalog = null; // in-memory after first load

async function loadVariableCatalog() {
  if (variableCatalog) return variableCatalog;

  const cacheKey = `variables:${ACS_YEAR}:${config.acs.dataset}`;
  const cached = getCached("cache", cacheKey, CACHE_TTL_VARS);
  if (cached) {
    variableCatalog = JSON.parse(cached);
    console.log(`Variable catalog loaded from cache: ${variableCatalog.length} variables`);
    return variableCatalog;
  }

  console.log("Fetching ACS variable catalog from Census API...");
  const url = `${ACS_BASE}/variables.json`;
  const data = await fetchJSON(url);

  // Filter to estimate variables (ending in E) with numeric predicateType
  const vars = [];
  for (const [code, meta] of Object.entries(data.variables)) {
    if (!code.endsWith("E")) continue;
    if (meta.predicateType !== "int" && meta.predicateType !== "float") continue;
    // Skip geography/annotation variables
    if (code === "NAME" || code.startsWith("GEO_")) continue;
    vars.push({
      code,
      label: meta.label || "",
      concept: meta.concept || "",
      group: meta.group || "",
    });
  }

  vars.sort((a, b) => a.code.localeCompare(b.code));
  variableCatalog = vars;

  setCache("cache", cacheKey, JSON.stringify(vars));
  console.log(`Variable catalog cached: ${vars.length} variables`);
  return vars;
}

function searchVariables(catalog, query, limit = 20) {
  const q = query.toLowerCase();
  const results = [];
  for (const v of catalog) {
    if (results.length >= limit) break;
    if (v.code.toLowerCase().includes(q) ||
        v.label.toLowerCase().includes(q) ||
        v.concept.toLowerCase().includes(q)) {
      results.push(v);
    }
  }
  return results;
}

// ---------------------------------------------------------------------------
// Ad-hoc variable layer registration
// ---------------------------------------------------------------------------

function ensureAdHocLayer(varCode) {
  const slug = `var-${varCode.toLowerCase()}`;
  if (SLUG_TO_NAME[slug]) return slug;

  const name = `__adhoc__${varCode}`;
  LAYERS[name] = {
    vars: [varCode],
    type: "count",
    value: (v) => v[0],
  };
  SLUG_TO_NAME[slug] = name;
  NAME_TO_SLUG[name] = slug;
  return slug;
}

// ---------------------------------------------------------------------------
// Fetch helpers
// ---------------------------------------------------------------------------

async function fetchJSON(url) {
  const resp = await fetch(url);
  if (!resp.ok) throw new Error(`Fetch failed: ${resp.status} ${resp.statusText} — ${url}`);
  return resp.json();
}

async function fetchTIGERGeoJSON(geoKey) {
  // Check geometry cache
  const cached = getCached("geometries", geoKey, CACHE_TTL_GEOM);
  if (cached) return JSON.parse(cached);

  const cfg = GEO_CONFIG[geoKey];
  const allFeatures = [];
  let offset = 0;
  const limit = 2000;

  while (true) {
    const params = new URLSearchParams({
      where: cfg.where,
      outFields: "GEOID,NAME",
      f: "geojson",
      resultOffset: String(offset),
      resultRecordCount: String(limit),
    });
    const url = `${cfg.url}?${params}`;
    const data = await fetchJSON(url);
    if (data.features) allFeatures.push(...data.features);
    if (!data.exceededTransferLimit) break;
    offset += limit;
  }

  const fc = { type: "FeatureCollection", features: allFeatures };
  setCache("geometries", geoKey, JSON.stringify(fc));
  console.log(`  Cached ${allFeatures.length} ${geoKey} geometries`);
  return fc;
}

async function fetchACSData(geoKey, varCodes) {
  const cfg = GEO_CONFIG[geoKey];
  const fields = ["NAME", ...varCodes].join(",");
  const rows = [];

  if (cfg.acsInPerCounty) {
    // Need one request per county
    const fetches = COUNTIES.map(async (county) => {
      const acsIn = `state:${STATE}+county:${county}`;
      const keyParam = CENSUS_API_KEY ? `&key=${CENSUS_API_KEY}` : "";
      const url = `${ACS_BASE}?get=${fields}&for=${cfg.acsFor}&in=${acsIn}${keyParam}`;
      return fetchJSON(url);
    });
    const results = await Promise.all(fetches);
    // Combine, skip header rows after the first
    for (let i = 0; i < results.length; i++) {
      const data = results[i];
      if (i === 0) rows.push(...data);        // include header
      else rows.push(...data.slice(1));        // skip header
    }
  } else {
    const keyParam = CENSUS_API_KEY ? `&key=${CENSUS_API_KEY}` : "";
    const url = `${ACS_BASE}?get=${fields}&for=${cfg.acsFor}&in=${cfg.acsIn}${keyParam}`;
    const data = await fetchJSON(url);
    rows.push(...data);
  }

  return rows;
}

// ---------------------------------------------------------------------------
// Join geometries + ACS data
// ---------------------------------------------------------------------------

function joinData(geometries, acsRows, geoKey, layerDef) {
  const cfg = GEO_CONFIG[geoKey];
  const header = acsRows[0];
  const dataRows = acsRows.slice(1);

  // Find column indices for the variable codes and GEOID columns
  const varIndices = layerDef.vars.map(v => header.indexOf(v));
  const geoidColIndices = cfg.geoidCols.map(col => header.indexOf(col));

  // Build GEOID → row lookup
  const geoidToRow = {};
  for (const row of dataRows) {
    const geoid = geoidColIndices.map(i => row[i]).join("");
    geoidToRow[geoid] = row;
  }

  let min = Infinity;
  let max = -Infinity;

  const features = geometries.features.map(feature => {
    const geoid = feature.properties.GEOID;
    const row = geoidToRow[geoid];

    const props = {
      GEOID: geoid,
      NAME: feature.properties.NAME,
    };

    if (row) {
      const rawVals = varIndices.map(i => {
        const v = parseFloat(row[i]);
        return isNaN(v) || v < 0 ? null : v; // ACS uses negative values for missing data
      });

      // Attach raw variable values
      for (let i = 0; i < layerDef.vars.length; i++) {
        props[layerDef.vars[i]] = rawVals[i];
      }

      // Compute derived value
      const hasNull = rawVals.some(v => v === null);
      const value = hasNull ? null : layerDef.value(rawVals);
      props.value = value;

      if (value !== null && isFinite(value)) {
        if (value < min) min = value;
        if (value > max) max = value;
      }
    } else {
      props.value = null;
    }

    return {
      type: "Feature",
      geometry: feature.geometry,
      properties: props,
    };
  });

  return {
    type: "FeatureCollection",
    metadata: {
      layer: null,  // filled in by caller
      type: layerDef.type,
      geography: geoKey,
      year: ACS_YEAR,
      source: "ACS 5-Year Estimates",
      min: min === Infinity ? 0 : min,
      max: max === -Infinity ? 0 : max,
    },
    features,
  };
}

// ---------------------------------------------------------------------------
// Shared layer builder (used by GeoJSON + MVT endpoints)
// ---------------------------------------------------------------------------

async function getLayerGeoJSON(geoKey, layerSlug) {
  const layerName = SLUG_TO_NAME[layerSlug];
  const layerDef = LAYERS[layerName];
  const cacheKey = `${geoKey}:${layerSlug}:${ACS_YEAR}`;

  // Check SQLite cache
  const cached = getCached("cache", cacheKey, CACHE_TTL_LAYERS);
  if (cached) {
    console.log(`Cache hit: ${cacheKey}`);
    return JSON.parse(cached);
  }

  console.log(`Building: ${cacheKey}`);
  const [geometries, acsRows] = await Promise.all([
    fetchTIGERGeoJSON(geoKey),
    fetchACSData(geoKey, layerDef.vars),
  ]);
  console.log(`  ${geometries.features.length} geometries, ${acsRows.length - 1} ACS rows`);

  const result = joinData(geometries, acsRows, geoKey, layerDef);
  result.metadata.layer = layerName;

  const json = JSON.stringify(result);
  setCache("cache", cacheKey, json);
  console.log(`  Cached: ${cacheKey} (${(json.length / 1024 / 1024).toFixed(1)} MB)`);

  return result;
}

// ---------------------------------------------------------------------------
// MVT tile index cache (in-memory)
// ---------------------------------------------------------------------------

const tileIndexCache = new Map();

async function getTileIndex(geoKey, layerSlug) {
  const indexKey = `${geoKey}:${layerSlug}`;
  if (tileIndexCache.has(indexKey)) return tileIndexCache.get(indexKey);

  const geojson = await getLayerGeoJSON(geoKey, layerSlug);
  const index = geojsonvt(geojson, {
    maxZoom: 16,
    tolerance: 3,
    extent: 4096,
    buffer: 64,
    promoteId: "GEOID",
  });

  tileIndexCache.set(indexKey, index);
  console.log(`  Tile index built: ${indexKey}`);
  return index;
}

// ---------------------------------------------------------------------------
// Request handler
// ---------------------------------------------------------------------------

async function handleRequest(req) {
  const url = new URL(req.url);
  const path = url.pathname;

  // CORS headers
  const corsHeaders = {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
  };

  if (req.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: corsHeaders });
  }

  // GET /demographics/layers
  if (path === "/demographics/layers") {
    const layers = Object.keys(LAYERS).map(name => ({
      name,
      slug: NAME_TO_SLUG[name],
      type: LAYERS[name].type,
    }));
    return Response.json(layers, { headers: corsHeaders });
  }

  // GET /demographics/variables?q=...&limit=...
  if (path === "/demographics/variables") {
    const q = url.searchParams.get("q") || "";
    const limit = parseInt(url.searchParams.get("limit") || "20", 10);
    if (q.length < 2) {
      return Response.json([], { headers: corsHeaders });
    }
    try {
      const catalog = await loadVariableCatalog();
      const results = searchVariables(catalog, q, limit);
      return Response.json(results, { headers: corsHeaders });
    } catch (err) {
      return Response.json(
        { error: "Failed to load variable catalog", detail: err.message },
        { status: 502, headers: corsHeaders }
      );
    }
  }

  // GET /demographics/metadata/:geo/var/:varCode
  const adHocMetaMatch = path.match(/^\/demographics\/metadata\/(counties|tracts|block-groups)\/var\/([A-Za-z0-9_]+)$/);
  if (adHocMetaMatch) {
    const [, geoKey, varCode] = adHocMetaMatch;
    try {
      const slug = ensureAdHocLayer(varCode);
      const result = await getLayerGeoJSON(geoKey, slug);
      // Use the variable code as the layer name for display
      const metadata = { ...result.metadata, layer: varCode };
      return Response.json(metadata, { headers: corsHeaders });
    } catch (err) {
      return Response.json(
        { error: "Failed to build ad-hoc layer", detail: err.message },
        { status: 502, headers: corsHeaders }
      );
    }
  }

  // GET /demographics/tiles/:geo/var/:varCode/:z/:x/:y.pbf
  const adHocTileMatch = path.match(/^\/demographics\/tiles\/(counties|tracts|block-groups)\/var\/([A-Za-z0-9_]+)\/(\d+)\/(\d+)\/(\d+)\.pbf$/);
  if (adHocTileMatch) {
    const [, geoKey, varCode, zStr, xStr, yStr] = adHocTileMatch;
    const z = parseInt(zStr, 10);
    const x = parseInt(xStr, 10);
    const y = parseInt(yStr, 10);

    try {
      const slug = ensureAdHocLayer(varCode);
      const index = await getTileIndex(geoKey, slug);
      const tile = index.getTile(z, x, y);

      if (!tile || !tile.features || tile.features.length === 0) {
        return new Response(null, { status: 204, headers: corsHeaders });
      }

      const layerId = `${geoKey}_${slug}`;
      const pbf = vtpbf.fromGeojsonVt({ [layerId]: tile }, { version: 2 });

      return new Response(Buffer.from(pbf), {
        headers: {
          ...corsHeaders,
          "Content-Type": "application/x-protobuf",
          "Content-Encoding": "identity",
        },
      });
    } catch (err) {
      console.error(`Ad-hoc tile error ${geoKey}/var/${varCode}/${z}/${x}/${y}:`, err);
      return Response.json(
        { error: "Failed to generate tile", detail: err.message },
        { status: 502, headers: corsHeaders }
      );
    }
  }

  // GET /demographics/metadata/:geo/:layer
  const metaMatch = path.match(/^\/demographics\/metadata\/(counties|tracts|block-groups)\/([a-z0-9-]+)$/);
  if (metaMatch) {
    const [, geoKey, layerSlug] = metaMatch;
    const layerName = SLUG_TO_NAME[layerSlug];
    if (!layerName) {
      return Response.json(
        { error: `Unknown layer: ${layerSlug}` },
        { status: 400, headers: corsHeaders }
      );
    }
    try {
      const result = await getLayerGeoJSON(geoKey, layerSlug);
      return Response.json(result.metadata, { headers: corsHeaders });
    } catch (err) {
      return Response.json(
        { error: "Failed to build layer", detail: err.message },
        { status: 502, headers: corsHeaders }
      );
    }
  }

  // GET /demographics/tiles/:geo/:layer/:z/:x/:y.pbf
  const tileMatch = path.match(/^\/demographics\/tiles\/(counties|tracts|block-groups)\/([a-z0-9-]+)\/(\d+)\/(\d+)\/(\d+)\.pbf$/);
  if (tileMatch) {
    const [, geoKey, layerSlug, zStr, xStr, yStr] = tileMatch;
    const layerName = SLUG_TO_NAME[layerSlug];
    if (!layerName) {
      return Response.json(
        { error: `Unknown layer: ${layerSlug}`, available: Object.values(NAME_TO_SLUG) },
        { status: 400, headers: corsHeaders }
      );
    }

    const z = parseInt(zStr, 10);
    const x = parseInt(xStr, 10);
    const y = parseInt(yStr, 10);

    try {
      const index = await getTileIndex(geoKey, layerSlug);
      const tile = index.getTile(z, x, y);

      if (!tile || !tile.features || tile.features.length === 0) {
        return new Response(null, { status: 204, headers: corsHeaders });
      }

      const layerId = `${geoKey}_${layerSlug}`;
      const pbf = vtpbf.fromGeojsonVt({ [layerId]: tile }, { version: 2 });

      return new Response(Buffer.from(pbf), {
        headers: {
          ...corsHeaders,
          "Content-Type": "application/x-protobuf",
          "Content-Encoding": "identity",
        },
      });
    } catch (err) {
      console.error(`Tile error ${geoKey}/${layerSlug}/${z}/${x}/${y}:`, err);
      return Response.json(
        { error: "Failed to generate tile", detail: err.message },
        { status: 502, headers: corsHeaders }
      );
    }
  }

  // GET /demographics/:geo/:layer (GeoJSON)
  const match = path.match(/^\/demographics\/(counties|tracts|block-groups)\/([a-z0-9-]+)$/);
  if (!match) {
    return Response.json({ error: "Not found" }, { status: 404, headers: corsHeaders });
  }

  const [, geoKey, layerSlug] = match;
  const layerName = SLUG_TO_NAME[layerSlug];
  if (!layerName) {
    return Response.json(
      { error: `Unknown layer: ${layerSlug}`, available: Object.values(NAME_TO_SLUG) },
      { status: 400, headers: corsHeaders }
    );
  }

  try {
    const result = await getLayerGeoJSON(geoKey, layerSlug);
    return new Response(JSON.stringify(result), {
      headers: { ...corsHeaders, "Content-Type": "application/geo+json" },
    });
  } catch (err) {
    console.error(`Error building ${geoKey}:${layerSlug}:`, err);
    return Response.json(
      { error: "Failed to build layer", detail: err.message },
      { status: 502, headers: corsHeaders }
    );
  }
}

// ---------------------------------------------------------------------------
// Pre-cache
// ---------------------------------------------------------------------------

async function precacheAll() {
  const geoKeys = Object.keys(GEO_CONFIG);
  const layerSlugs = Object.values(NAME_TO_SLUG);
  const total = geoKeys.length * layerSlugs.length;
  let done = 0;
  let skipped = 0;

  console.log(`Pre-caching ${total} layer/geography combinations...`);

  for (const geoKey of geoKeys) {
    // Pre-fetch geometry (shared across all layers for this geography)
    await fetchTIGERGeoJSON(geoKey);

    for (const slug of layerSlugs) {
      const cacheKey = `${geoKey}:${slug}:${ACS_YEAR}`;
      const cached = getCached("cache", cacheKey, CACHE_TTL_LAYERS);
      if (cached) {
        skipped++;
        done++;
        continue;
      }

      try {
        await getLayerGeoJSON(geoKey, slug);
        // Also build tile index so first tile request is instant
        await getTileIndex(geoKey, slug);
        done++;
        console.log(`  [${done}/${total}] ${geoKey}/${slug} ✓`);
      } catch (err) {
        done++;
        console.error(`  [${done}/${total}] ${geoKey}/${slug} FAILED: ${err.message}`);
      }
    }
  }

  console.log(`Pre-cache complete: ${done - skipped} built, ${skipped} already cached`);
}

// ---------------------------------------------------------------------------
// Server
// ---------------------------------------------------------------------------

const server = Bun.serve({
  port: PORT,
  idleTimeout: 120,
  fetch: handleRequest,
});

console.log(`Demographics proxy listening on http://localhost:${server.port}`);
console.log(`  ${Object.keys(LAYERS).length} layers available`);
console.log(`  ACS year: ${ACS_YEAR}`);
console.log(`  Census API key: ${CENSUS_API_KEY ? "configured" : "NOT SET (may be rate-limited)"}`);

// Start pre-caching in the background (server is already accepting requests)
precacheAll();
