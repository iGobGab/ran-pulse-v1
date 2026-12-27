import fs from 'fs';
import path from 'path';
import { pathToFileURL } from 'url';

// Usage:
// node scripts/import-tha-admin.mjs [dirPath] [apiBaseUrl]
// Example:
// node scripts/import-tha-admin.mjs "D:\Education\Agentic AI - DISDA\Antigravity\Data_Ref\Map_Polygon\tha_admin_boundaries\tha_admin_boundaries" "https://ran-pulse-v1-production.up.railway.app/api/v1"

const DEFAULT_DIR =
  'D:\\Education\\Agentic AI - DISDA\\Data_Ref\\tha_admin_boundaries';
const DEFAULT_API = 'http://127.0.0.1:3000/api/v1';

const targetDir = process.argv[2] || DEFAULT_DIR;
const apiBase = (process.argv[3] || DEFAULT_API).replace(/\/$/, '');
const actorUserId = process.env.RAN_ACTOR_USER_ID || 'usr-rf'; // RF_ENGINEER (has serving_cell:manage)

function classifyAdminLevel(fileName) {
  const lower = fileName.toLowerCase();
  if (lower.includes('adm1') || lower.includes('admin1') || lower.includes('prov')) {
    return { layerGroup: 'PROVINCE', tableName: 'TH_PROVINCE' };
  }
  if (lower.includes('adm2') || lower.includes('admin2') || lower.includes('dist') || lower.includes('amphoe')) {
    return { layerGroup: 'DISTRICT', tableName: 'TH_DISTRICT' };
  }
  if (lower.includes('adm3') || lower.includes('admin3') || lower.includes('subd') || lower.includes('tambon')) {
    return { layerGroup: 'SUBDISTRICT', tableName: 'TH_SUBDISTRICT' };
  }
  if (lower.includes('adm0') || lower.includes('admin0') || lower.includes('region')) {
    return { layerGroup: 'REGION', tableName: 'TH_REGION' };
  }
  return { layerGroup: 'CUSTOM', tableName: path.basename(fileName, path.extname(fileName)) };
}

function simplifyCoords(ring, maxPts = 100) {
  if (!Array.isArray(ring) || ring.length <= maxPts) return ring;
  const step = Math.ceil(ring.length / maxPts);
  const out = [];
  for (let i = 0; i < ring.length; i += step) out.push(ring[i]);
  return out;
}

/**
 * Streams large GeoJSON FeatureCollection files (>50MB, avoiding V8 ERR_STRING_TOO_LONG)
 * and yields simplified Feature objects in batches.
 */
async function streamGeoJsonFeatures(filePath, onBatch, batchSize = 100, maxPts = 75) {
  const stream = fs.createReadStream(filePath, { encoding: 'utf8', highWaterMark: 512 * 1024 });
  let inFeatures = false;
  let depth = 0;
  let inString = false;
  let escaped = false;
  let objBuf = '';
  let batch = [];

  for await (const chunk of stream) {
    for (let i = 0; i < chunk.length; i++) {
      const ch = chunk[i];
      if (!inFeatures) {
        objBuf += ch;
        if (objBuf.length > 200) objBuf = objBuf.slice(-200);
        if (objBuf.endsWith('"features"') || objBuf.endsWith('"features":')) {
          inFeatures = true;
          objBuf = '';
        }
        continue;
      }

      if (depth === 0) {
        if (ch === '{') {
          depth = 1;
          objBuf = '{';
          inString = false;
          escaped = false;
        }
        continue;
      }

      objBuf += ch;
      if (escaped) {
        escaped = false;
        continue;
      }
      if (ch === '\\' && inString) {
        escaped = true;
        continue;
      }
      if (ch === '"') {
        inString = !inString;
        continue;
      }
      if (!inString) {
        if (ch === '{') depth += 1;
        else if (ch === '}') {
          depth -= 1;
          if (depth === 0) {
            try {
              const feat = JSON.parse(objBuf);
              if (feat?.geometry?.type === 'Polygon' && Array.isArray(feat.geometry.coordinates?.[0])) {
                feat.geometry.coordinates = [simplifyCoords(feat.geometry.coordinates[0], maxPts)];
                batch.push(feat);
              } else if (feat?.geometry?.type === 'MultiPolygon' && Array.isArray(feat.geometry.coordinates)) {
                let best = [];
                for (const poly of feat.geometry.coordinates) {
                  if (poly?.[0] && poly[0].length > best.length) best = poly[0];
                }
                if (best.length >= 3) {
                  batch.push({
                    type: 'Feature',
                    properties: feat.properties || {},
                    geometry: { type: 'Polygon', coordinates: [simplifyCoords(best, maxPts)] },
                  });
                }
              }
            } catch {
              // skip malformed feature
            }
            objBuf = '';
            if (batch.length >= batchSize) {
              await onBatch(batch);
              batch = [];
            }
          }
        }
      }
    }
  }
  if (batch.length > 0) {
    await onBatch(batch);
  }
}

function collectFilesRecursive(dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...collectFilesRecursive(full));
    } else {
      out.push(full);
    }
  }
  return out;
}

async function main() {
  if (!fs.existsSync(targetDir)) {
    console.error(`[ERROR] Directory not found: ${targetDir}`);
    process.exit(1);
  }

  const allFiles = collectFilesRecursive(targetDir);
  const candidates = allFiles.filter((f) => {
    const ext = path.extname(f).toLowerCase();
    return ext === '.shp' || ext === '.geojson' || ext === '.json' || ext === '.mif';
  });

  if (candidates.length === 0) {
    console.error(`[ERROR] No .shp / .geojson / .mif files found in ${targetDir}`);
    process.exit(1);
  }

  console.log(`Found ${candidates.length} boundary file(s) in ${targetDir}`);
  console.log(`Target API: ${apiBase} (actor=${actorUserId})`);

  // Authenticate to obtain Bearer token (supports ALLOW_HEADER_ACTOR=false on Railway)
  let authToken = null;
  const loginUser = process.env.RAN_LOGIN_USER || 'somchai';
  const loginPass = process.env.RAN_LOGIN_PASS || 'rf1234';
  try {
    const loginRes = await fetch(`${apiBase}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: loginUser, password: loginPass }),
    });
    if (loginRes.ok) {
      const loginJson = await loginRes.json();
      authToken = loginJson.token || null;
      console.log(`Authenticated as ${loginJson.user?.displayName || loginUser} (${loginJson.user?.role || 'RF_ENGINEER'})`);
    }
  } catch {
    // Fallback to X-Actor-User-Id header if local dev
  }

  // Dynamic import of server/polygonFormatParser.ts via tsx or direct JSON upload
  const parserPath = pathToFileURL(path.resolve(process.cwd(), 'server', 'polygonFormatParser.ts')).href;
  let parsePolygonUpload;
  try {
    ({ parsePolygonUpload } = await import(parserPath));
  } catch {
    console.error('Please run this script with tsx: node ./node_modules/tsx/dist/cli.mjs scripts/import-tha-admin.mjs');
    process.exit(1);
  }

  for (const filePath of candidates) {
    const fileName = path.basename(filePath);
    const ext = path.extname(filePath).toLowerCase();
    const { layerGroup, tableName } = classifyAdminLevel(fileName);

    // Skip adm0/admin0 country outline
    if (fileName.toLowerCase().includes('adm0') || fileName.toLowerCase().includes('admin0')) {
      console.log(`- Skipping country outline ${fileName}`);
      continue;
    }

    const fileSizeMb = fs.statSync(filePath).size / (1024 * 1024);
    console.log(`\nParsing ${fileName} (${fileSizeMb.toFixed(1)} MB) -> Table: ${tableName} (${layerGroup})...`);

    if ((ext === '.geojson' || ext === '.json') && fileSizeMb > 40) {
      let totalUploaded = 0;
      let batchIdx = 0;
      const maxPts = layerGroup === 'SUBDISTRICT' ? 45 : 75;
      await streamGeoJsonFeatures(
        filePath,
        async (featuresBatch) => {
          batchIdx += 1;
          const payload = JSON.stringify({
            fileName: `${tableName}_part_${batchIdx}.geojson`,
            format: 'GEOJSON',
            textContent: JSON.stringify({ type: 'FeatureCollection', features: featuresBatch }),
            layerGroup,
            tableName,
            skipDirectory: true,
          });
          let res;
          for (let attempt = 1; attempt <= 2; attempt++) {
            try {
              res = await fetch(`${apiBase}/polygons/import`, {
                method: 'POST',
                headers: {
                  'Content-Type': 'application/json',
                  'X-Actor-User-Id': actorUserId,
                  ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
                },
                body: payload,
              });
              break;
            } catch (e) {
              if (attempt === 2) throw e;
              await new Promise((r) => setTimeout(r, 1000));
            }
          }
          if (!res || !res.ok) {
            const errText = res ? await res.text() : 'No response';
            console.error(`  [ERROR] Stream batch ${batchIdx} failed (${res?.status}): ${errText}`);
            return;
          }
          const data = await res.json();
          totalUploaded += data.importedCount || featuresBatch.length;
          process.stdout.write(`  Streamed & uploaded ${totalUploaded} features...\r`);
        },
        100,
        maxPts
      );
      console.log(`  Done: ${totalUploaded} polygons added to ${tableName} (${layerGroup}).`);
      continue;
    }
    let parsed;
    if (ext === '.shp') {
      const base = filePath.slice(0, -4);
      const dbfPath = fs.existsSync(`${base}.dbf`) ? `${base}.dbf` : fs.existsSync(`${base}.DBF`) ? `${base}.DBF` : null;
      parsed = parsePolygonUpload({
        fileName,
        contentBase64: fs.readFileSync(filePath).toString('base64'),
        dbfBase64: dbfPath ? fs.readFileSync(dbfPath).toString('base64') : undefined,
      });
    } else if (ext === '.mif') {
      const base = filePath.slice(0, -4);
      const midPath = fs.existsSync(`${base}.mid`) ? `${base}.mid` : null;
      parsed = parsePolygonUpload({
        fileName,
        textContent: fs.readFileSync(filePath, 'utf8'),
        midTextContent: midPath ? fs.readFileSync(midPath, 'utf8') : undefined,
      });
    } else {
      parsed = parsePolygonUpload({
        fileName,
        textContent: fs.readFileSync(filePath, 'utf8'),
      });
    }

    console.log(`  Parsed ${parsed.items.length} features (${parsed.format}). Uploading in batches of 150...`);
    const batchSize = 150;
    let totalUploaded = 0;
    for (let i = 0; i < parsed.items.length; i += batchSize) {
      const slice = parsed.items.slice(i, i + batchSize);
      const fc = {
        type: 'FeatureCollection',
        features: slice.map((item) => ({
          type: 'Feature',
          properties: { NAME: item.name, ...item.attributes },
          geometry: {
            type: 'Polygon',
            coordinates: [item.polygon.map((p) => [p.lng, p.lat])],
          },
        })),
      };

      const res = await fetch(`${apiBase}/polygons/import`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Actor-User-Id': actorUserId,
          ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
        },
        body: JSON.stringify({
          fileName: `${tableName}_part_${Math.floor(i / batchSize) + 1}.geojson`,
          format: 'GEOJSON',
          textContent: JSON.stringify(fc),
          layerGroup,
          tableName,
        }),
      });

      if (!res.ok) {
        const errText = await res.text();
        console.error(`  [ERROR] Batch ${i / batchSize + 1} failed (${res.status}): ${errText}`);
        break;
      }
      const data = await res.json();
      totalUploaded += data.importedCount || slice.length;
      process.stdout.write(`  Uploaded ${totalUploaded}/${parsed.items.length}...\r`);
    }
    console.log(`  Done: ${totalUploaded} polygons added to ${tableName} (${layerGroup}).`);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
